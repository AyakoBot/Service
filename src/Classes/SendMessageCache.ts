import { inspect } from 'node:util';

import { RequestHandlerError, type API as CustomAPI } from '@ayako/api';
import { logger, type RMessage } from '@ayako/utility';
import type { APIAllowedMentions, CreateMessageOptions } from '@discordjs/core';
import { MessageFlags } from 'discord-api-types/v10';

import {
 arm,
 claim,
 dataKey,
 disarm,
 isArmed,
 scanDataKeys,
 setData,
 stripDataPrefix,
 stripMarkerPrefix,
} from '../Util/schedule.js';

import type { MessagePayload } from './abstracts/MessagePayload.js';
import type Client from './Client.js';

export enum MergeKey {
 Prefix = 'message-merge:',
}

type Deferred<T> = {
 promise: Promise<T>;
 resolve: (value: T) => void;
 reject: (reason?: unknown) => void;
};

type DebugInfo = { origin: string; reason: string };

type Stored = {
 guildId: string | '@me';
 bodies: CreateMessageOptions[];
 debugInfo: DebugInfo[];
};

type Entry = Stored & {
 channelId: string;
 deferreds: Deferred<RMessage | undefined>[];
 api: CustomAPI | null;
 persisted: Promise<void>;
};

const mergeCap = 10;
const mergeKey = (channelId: string) => `${MergeKey.Prefix}${channelId}`;

export default class SendMessageCache {
 client: typeof Client.prototype;
 private live: Map<string, Entry> = new Map();

 constructor(client: typeof Client.prototype) {
  this.client = client;
  client.cache.on('scheduleExpired', (key: unknown) => {
   this.onScheduleExpired(String(key)).catch((error) =>
    logger.error('[SendMessageCache] Failed to flush an expired merge:', error),
   );
  });
  logger.debug('[SendMessageCache] Initialized');
 }

 private createDeferred = <T>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
   resolve = res;
   reject = rej;
  });
  return { promise, resolve, reject };
 };

 private isCV2 = (body: CreateMessageOptions): boolean =>
  Boolean((body.flags ?? 0) & MessageFlags.IsComponentsV2);

 private persistable = (payload: MessagePayload): boolean =>
  !payload.api && !payload.files.length && !!this.client.cache.scheduleDb;

 private serialize = (entry: Entry): string =>
  JSON.stringify({ guildId: entry.guildId, bodies: entry.bodies, debugInfo: entry.debugInfo });

 private persist = (entry: Entry, write: () => Promise<unknown>) => {
  entry.persisted = entry.persisted
   .then(write)
   .then(() => undefined)
   .catch((error) =>
    logger.error('[SendMessageCache] Failed to persist merge for', entry.channelId, error),
   );
  return entry.persisted;
 };

 private flush = async (entry: Entry) => {
  if (this.live.get(entry.channelId) === entry) this.live.delete(entry.channelId);

  await this.persist(entry, () => disarm.call(this.client, mergeKey(entry.channelId)));
  await this.send(entry);
 };

 private appendToEntry = async (
  entry: Entry,
  body: CreateMessageOptions,
  debug: DebugInfo,
 ): Promise<RMessage | undefined> => {
  const deferred = this.createDeferred<RMessage | undefined>();
  entry.bodies.push(body);
  entry.deferreds.push(deferred);
  entry.debugInfo.push(debug);
  logger.silly('[SendMessageCache] Added to existing queue, count:', entry.bodies.length);

  if (entry.bodies.length >= mergeCap) {
   logger.debug('[SendMessageCache] Queue full (10), sending immediately');
   await this.flush(entry);
   return deferred.promise;
  }

  void this.persist(entry, () =>
   setData.call(this.client, mergeKey(entry.channelId), this.serialize(entry)),
  );
  return deferred.promise;
 };

 queueMessage = async (
  rawChannelId: string | Promise<string | undefined>,
  guildId: string | '@me',
  payload: MessagePayload,
  timeout: number,
 ): Promise<RMessage | undefined> => {
  const channelId = await rawChannelId;
  if (!channelId) {
   logger.silly('[SendMessageCache] No channelId resolved, skipping message');
   return undefined;
  }

  logger.silly('[SendMessageCache] Queueing message for channel:', channelId);

  const body = payload.getAPIPayload();
  const debug = { origin: payload.origin, reason: payload.reason };
  const existing = this.live.get(channelId);

  if (
   existing &&
   (this.isCV2(existing.bodies[0]) !== this.isCV2(body) || !this.persistable(payload))
  ) {
   void this.flush(existing);
  } else if (existing) {
   return this.appendToEntry(existing, body, debug);
  }

  const deferred = this.createDeferred<RMessage | undefined>();
  const entry: Entry = {
   channelId,
   guildId,
   bodies: [body],
   debugInfo: [debug],
   deferreds: [deferred],
   api: payload.api,
   persisted: Promise.resolve(),
  };

  if (payload.content || timeout <= 0 || !this.persistable(payload)) {
   logger.silly('[SendMessageCache] Immediate send (content, no timeout or unpersistable)');
   await this.send(entry);
   return deferred.promise;
  }

  this.live.set(channelId, entry);
  logger.silly('[SendMessageCache] Scheduled send in', timeout, 'ms');

  void this.persist(entry, () =>
   arm.call(this.client, mergeKey(channelId), this.serialize(entry), timeout / 1000),
  );

  return deferred.promise;
 };

 reconcile = async () => {
  const raws = await scanDataKeys.call(this.client, `${dataKey(MergeKey.Prefix)}*`);

  for (const raw of raws) {
   const key = stripDataPrefix(raw);
   if (this.live.has(key.slice(MergeKey.Prefix.length))) continue;
   if (await isArmed.call(this.client, key)) continue;
   await this.sendStored(key);
  }
 };

 private onScheduleExpired = async (rawKey: string) => {
  const key = stripMarkerPrefix(rawKey);
  if (!key.startsWith(MergeKey.Prefix)) return;

  const entry = this.live.get(key.slice(MergeKey.Prefix.length));
  if (entry) {
   await this.flush(entry);
   return;
  }

  await this.sendStored(key);
 };

 private sendStored = async (key: string) => {
  const raw = await claim.call(this.client, key);
  if (!raw) return;

  const stored = JSON.parse(raw) as Stored;
  await this.send({
   ...stored,
   channelId: key.slice(MergeKey.Prefix.length),
   deferreds: [],
   api: null,
   persisted: Promise.resolve(),
  });
 };

 private send = async (entry: Entry, trace: Error = new Error()) => {
  logger.debug('[SendMessageCache] Sending', entry.bodies.length, 'payloads to', entry.channelId);

  let api: CustomAPI | undefined;

  try {
   const payloads = entry.bodies;
   const flags = payloads.reduce((acc, p) => acc | (p.flags ?? 0), 0) || undefined;
   api = entry.api ?? (await this.client.getAPI(entry.guildId));

   const send =
    entry.guildId === '@me'
     ? api.channels.createDirectMessage.bind(api.channels)
     : api.channels.createMessage.bind(api.channels);
   const apiMessage = await send(
     entry.channelId,
     {
      embeds: payloads.flatMap((p) => p.embeds ?? []),
      content: payloads
       .map((p) => p.content)
       .filter(Boolean)
       .join('\n'),
      files: payloads.flatMap((p) => p.files ?? []),
      components: payloads.flatMap((p) => p.components ?? []),
      allowed_mentions: this.mergeAllowedMentions(payloads.map((p) => p.allowed_mentions)),
      message_reference: payloads.find((p) => p.message_reference)?.message_reference,
      flags,
     },
     {
      origin: entry.debugInfo.map((d) => d.origin).join(', '),
      reason: entry.debugInfo.map((d) => d.reason).join(', '),
     },
    )
    .catch((e: Error) =>
     new RequestHandlerError({ guildId: entry.guildId, channelId: entry.channelId }, e.message)
      .setAction('createMessage')
      .setAppId(this.client.user?.id || '')
      .setDetail(String(trace.stack))
      .setError(e),
    );

   if (apiMessage instanceof RequestHandlerError) {
    logger.debug('[SendMessageCache] 1 Failed to send message to', entry.channelId);
    logger.debug(inspect(apiMessage));
    logger.debug(inspect(apiMessage.cause));
    entry.deferreds.forEach((d) => d.resolve(undefined));
    return;
   }

   logger.silly('[SendMessageCache] Message sent successfully:', apiMessage.id);
   const rMessage = this.client.cache.messages.apiToR(apiMessage, entry.guildId);
   entry.deferreds.forEach((d) => d.resolve(rMessage));
  } catch (error) {
   logger.error('[SendMessageCache] 2 Failed to send message to', entry.channelId, error);
   entry.deferreds.forEach((d) => d.reject(error));
   if (api && api.listenerCount('error') > 0) api.emit('error', error);
  }
 };

 private mergeAllowedMentions(
  mentionsArray: (CreateMessageOptions['allowed_mentions'] | undefined)[],
 ): APIAllowedMentions {
  const merged: APIAllowedMentions = { parse: [], users: [], roles: [], replied_user: true };

  for (const mentions of mentionsArray) {
   if (!mentions) continue;
   if (mentions.parse) merged.parse!.push(...mentions.parse);
   if (mentions.users) merged.users!.push(...mentions.users);
   if (mentions.roles) merged.roles!.push(...mentions.roles);
   if (mentions.replied_user === false) merged.replied_user = false;
  }

  return merged;
 }
}

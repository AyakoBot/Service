import { RequestHandlerError } from '@ayako/api';

import {
 arm,
 claim,
 dataKey,
 isArmed,
 scanDataKeys,
 stripDataPrefix,
 stripMarkerPrefix,
} from '../Util/schedule.js';

import type Client from './Client.js';

export enum MessageDeleteKey {
 Prefix = 'message-delete:',
}

export type MessageDelete = {
 plugin: string;
 guildId: string;
 channelId: string;
 messageIds: string[];
 reason: string;
};

export default class MessageDeletes {
 client: Client;

 constructor(client: Client) {
  this.client = client;
  client.cache.on('scheduleExpired', (rawKey: unknown) => {
   const key = stripMarkerPrefix(String(rawKey));
   if (!key.startsWith(MessageDeleteKey.Prefix)) return;

   this.run(key).catch((error: Error) =>
    this.client.logger.error('[MessageDeletes] Scheduled delete failed:', error),
   );
  });
 }

 later = async (job: MessageDelete, seconds: number) => {
  if (!job.messageIds.length) return;

  const key = `${MessageDeleteKey.Prefix}${job.channelId}:${job.messageIds[0]}`;
  await arm.call(this.client, key, JSON.stringify(job), seconds);
 };

 reconcile = async () => {
  const raws = await scanDataKeys.call(this.client, `${dataKey(MessageDeleteKey.Prefix)}*`);

  for (const raw of raws) {
   const key = stripDataPrefix(raw);
   if (!(await isArmed.call(this.client, key))) await this.run(key);
  }
 };

 private run = async (key: string) => {
  const raw = await claim.call(this.client, key);
  if (!raw) return;

  const job = JSON.parse(raw) as MessageDelete;
  const plugin = this.client.plugins.find((p) => p.name === job.plugin);
  const api = plugin ? await plugin.getAPI(job.guildId) : await this.client.getAPI(job.guildId);

  for (const messageId of job.messageIds) {
   const res = await api.channels.deleteMessage(job.channelId, messageId, {
    origin: job.plugin,
    reason: job.reason,
   });
   if (res instanceof RequestHandlerError) plugin?.nonFatalError(res, 'scheduled message delete');
  }
 };
}

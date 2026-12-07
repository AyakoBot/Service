/* eslint-disable @typescript-eslint/naming-convention */
import { RequestHandlerError, type API } from '@ayako/api';
import {
 getChannelPerms,
 getGuildPerms,
 type BridgeSendTarget,
 type BridgeSent,
 type RThread,
} from '@ayako/utility';
import {
 AllowedMentionsTypes,
 ChannelType,
 MessageFlags,
 PermissionFlagsBits,
 type APIAllowedMentions,
} from 'discord-api-types/v10';

import { isBotWebhook, resolveBotWebhook } from '../../../Util/botWebhook.js';
import { messageLinkPattern } from '../../../Util/messageLink.js';
import parseHttpUrl from '../../../Util/parseHttpUrl.js';
import type SettingsPlugin from '../Plugin.js';

import { designTableOf, type SendPayload } from './bridgeDesigns.js';
import { BridgeError, BridgeSendKind, liveSchema, ORIGIN } from './bridgeGuard.js';
import { postSettingsLog, SettingsLogAction } from './settingsLog.js';

type SendArgs = {
 guildId: string;
 userId: string;
 setting: string;
 json: unknown;
 content?: string;
 target: BridgeSendTarget;
};

interface Place {
 id: string;
 thread: RThread | null;
 voice: boolean;
}

interface EditTarget {
 channelId: string;
 messageId: string;
 webhookId?: string;
 authorId: string;
 allowedMentions: APIAllowedMentions;
}

type Permission = keyof typeof PermissionFlagsBits;

const WEBHOOK_NAME_LIMIT = 80;
const RESERVED_WEBHOOK_NAME = /clyde|discord/i;
const CHANNEL_SEND: Permission[] = ['ViewChannel', 'SendMessages'];
const THREAD_SEND: Permission[] = ['ViewChannel', 'SendMessagesInThreads'];
const VOICE_TYPES = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];

enum PermsDebug {
 NotCached = 4,
 MemberNotCached = 5,
 GuildNotCached = 8,
 RolesNotCached = 10,
}

const UNRESOLVED_DEBUG = new Set<number>([
 PermsDebug.NotCached,
 PermsDebug.MemberNotCached,
 PermsDebug.GuildNotCached,
 PermsDebug.RolesNotCached,
]);

const threadGuards: { applies: (thread: RThread) => boolean; reason: string }[] = [
 {
  applies: (thread) => thread.type === ChannelType.PrivateThread,
  reason: 'Sending to a private thread needs Manage Threads',
 },
 {
  applies: (thread) => !!thread.thread_metadata?.locked,
  reason: 'Sending to a locked thread needs Manage Threads',
 },
];

const unknownChannel = () => new BridgeError(404, 'Unknown channel');
const unknownMessage = () => new BridgeError(404, 'Unknown message');
const unresolved = () =>
 new BridgeError(422, 'Could not resolve your server membership, try again');
const notOurs = () => new BridgeError(403, 'That message was not sent by Ayako or its webhook');
const refusedByDiscord = () => new BridgeError(502, 'Discord refused the message');

const reasonOf = (reason: string) => ({ origin: ORIGIN, reason });

const holds = (allow: bigint, bit: bigint) =>
 (allow & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator ||
 (allow & bit) === bit;

const webhookProfile = (target: { username?: string; avatarUrl?: string }) => {
 const username = target.username?.trim() || undefined;
 const avatarUrl = target.avatarUrl?.trim() || undefined;
 if (username && username.length > WEBHOOK_NAME_LIMIT) {
  throw new BridgeError(422, `Webhook names must be 1 to ${WEBHOOK_NAME_LIMIT} characters`);
 }
 if (username && RESERVED_WEBHOOK_NAME.test(username)) {
  throw new BridgeError(422, 'Webhook names cannot contain "clyde" or "discord"');
 }
 if (avatarUrl && !parseHttpUrl(avatarUrl)) {
  throw new BridgeError(422, 'The avatar must be an http or https link');
 }
 return { username, avatar_url: avatarUrl };
};

class DesignSend {
 constructor(
  private readonly plugin: SettingsPlugin,
  private readonly api: API,
  private readonly payload: SendPayload,
  private readonly args: SendArgs,
 ) {}

 async toChannel(): Promise<BridgeSent> {
  const { channelId } = this.args.target as { channelId: string };
  const allowed_mentions = await this.authorize(await this.place(channelId, unknownChannel));

  const message = await this.api.channels.createMessage(
   channelId,
   { ...this.payload.body, allowed_mentions },
   reasonOf('Sending a design from the Dashboard'),
  );
  if (message instanceof RequestHandlerError) throw refusedByDiscord();
  return { channelId, messageId: message.id };
 }

 async toWebhook(): Promise<BridgeSent> {
  const target = this.args.target as { channelId: string; username?: string; avatarUrl?: string };
  const { channelId } = target;
  const profile = webhookProfile(target);
  const place = await this.place(channelId, unknownChannel);
  if (place.thread) throw new BridgeError(422, 'Webhooks cannot post in threads, pick a channel');
  const allowed_mentions = await this.authorize(place, ['ManageWebhooks']);
  await this.botManagesWebhooks(place);

  const webhook = await resolveBotWebhook.call(this.api, channelId, ORIGIN);
  if (!webhook) throw refusedByDiscord();

  const message = await this.api.webhooks.executeWait(
   webhook.id,
   webhook.token,
   {
    ...this.payload.body,
    ...profile,
    allowed_mentions,
    ...this.payload.webhookQuery,
   },
   reasonOf('Sending a design through the bot webhook from the Dashboard'),
  );
  if (message instanceof RequestHandlerError) throw refusedByDiscord();
  return { channelId, messageId: message.id };
 }

 async edit(): Promise<BridgeSent> {
  const target = await this.editTarget();
  await (target.webhookId ? this.editAsWebhook(target) : this.editAsBot(target));
  return { channelId: target.channelId, messageId: target.messageId };
 }

 private async place(channelId: string, missing: () => BridgeError): Promise<Place> {
  const { cache } = this.plugin.client;
  const channel = await cache.channels.get(channelId);
  if (channel) {
   if (channel.guild_id !== this.args.guildId) throw missing();
   return { id: channelId, thread: null, voice: VOICE_TYPES.includes(channel.type) };
  }

  const thread = await cache.threads.get(channelId);
  if (thread?.guild_id !== this.args.guildId) throw missing();
  return { id: channelId, thread, voice: false };
 }

 private async readPerms(userId: string, place: Place) {
  const { guildId } = this.args;
  const { cache } = this.plugin.client;
  return Promise.all([
   getGuildPerms.call(cache, guildId, userId),
   getChannelPerms.call(cache, guildId, userId, place.id),
  ]);
 }

 private async permsOf(userId: string, place: Place) {
  const perms = await this.readPerms(userId, place);
  if (perms[1].debug !== PermsDebug.MemberNotCached) return perms;

  const member = await this.api.guilds.getMember(
   this.args.guildId,
   userId,
   reasonOf('Fetching a member missing from the cache'),
  );
  return member instanceof RequestHandlerError ? perms : this.readPerms(userId, place);
 }

 private async botManagesWebhooks(place: Place): Promise<void> {
  const [, bot] = await this.permsOf(this.api.botId, place);
  if (holds(bot.allow, PermissionFlagsBits.ManageWebhooks)) return;

  const t = await this.plugin.t(this.args.guildId);
  throw new BridgeError(
   403,
   `The bot needs ${t.base.permissions.perms.ManageWebhooks()} in that channel`,
  );
 }

 private async authorize(place: Place, extra: Permission[] = []): Promise<APIAllowedMentions> {
  const { guildId, userId } = this.args;
  const [guild, channel] = await this.permsOf(userId, place);
  if ([guild.debug, channel.debug].some((debug) => UNRESOLVED_DEBUG.has(debug))) {
   throw unresolved();
  }

  const needed: Permission[] = [
   ...(place.thread ? THREAD_SEND : CHANNEL_SEND),
   ...(place.voice ? (['Connect'] as Permission[]) : []),
   ...extra,
  ];
  const missing = needed.find((name) => !holds(channel.allow, PermissionFlagsBits[name]));
  if (missing) {
   const t = await this.plugin.t(guildId);
   throw new BridgeError(403, `You need ${t.base.permissions.perms[missing]()} in that channel`);
  }

  const { thread } = place;
  const guard =
   thread && !holds(channel.allow, PermissionFlagsBits.ManageThreads)
    ? threadGuards.find(({ applies }) => applies(thread))
    : undefined;
  if (guard) throw new BridgeError(403, guard.reason);

  return {
   parse: holds(channel.allow, PermissionFlagsBits.MentionEveryone)
    ? [AllowedMentionsTypes.User]
    : [],
  };
 }

 private async editTarget(): Promise<EditTarget> {
  const { messageLink } = this.args.target as { messageLink: string };
  const match = messageLink.match(messageLinkPattern);
  if (!match || match[1] !== this.args.guildId) throw unknownMessage();

  const [, , channelId, messageId] = match;
  const allowedMentions = await this.authorize(await this.place(channelId, unknownMessage));

  const message = await this.api.channels.getMessage(
   channelId,
   messageId,
   reasonOf('Fetching a message for a Dashboard edit'),
  );
  if (message instanceof RequestHandlerError) throw unknownMessage();
  if (Boolean((message.flags ?? 0) & MessageFlags.IsComponentsV2) !== this.payload.v2) {
   throw new BridgeError(422, this.payload.mismatch);
  }

  return {
   channelId,
   messageId,
   webhookId: message.webhook_id,
   authorId: message.author_id,
   allowedMentions,
  };
 }

 private async editAsWebhook(target: EditTarget): Promise<void> {
  const webhooks = await this.api.channels.getWebhooks(
   target.channelId,
   reasonOf('Resolving the webhook of a Dashboard edit'),
  );
  if (webhooks instanceof RequestHandlerError) throw refusedByDiscord();

  const own = webhooks.find(
   (hook) => hook.id === target.webhookId && isBotWebhook(hook, this.api.botId),
  );
  if (!own?.token) throw notOurs();

  const edited = await this.api.webhooks.editMessage(
   own.id,
   own.token,
   target.messageId,
   { ...this.payload.edit, allowed_mentions: target.allowedMentions, ...this.payload.webhookQuery },
   reasonOf('Editing a webhook message from the Dashboard'),
  );
  if (edited instanceof RequestHandlerError) throw refusedByDiscord();
 }

 private async editAsBot(target: EditTarget): Promise<void> {
  if (target.authorId !== this.api.botId) throw notOurs();

  const edited = await this.api.channels.editMessage(
   target.channelId,
   target.messageId,
   { ...this.payload.edit, allowed_mentions: target.allowedMentions },
   reasonOf('Editing a bot message from the Dashboard'),
  );
  if (edited instanceof RequestHandlerError) throw refusedByDiscord();
 }
}

const targets: Record<BridgeSendKind, (this: DesignSend) => Promise<BridgeSent>> = {
 [BridgeSendKind.Channel]: DesignSend.prototype.toChannel,
 [BridgeSendKind.Webhook]: DesignSend.prototype.toWebhook,
 [BridgeSendKind.Edit]: DesignSend.prototype.edit,
};

const logActions: Record<BridgeSendKind, SettingsLogAction> = {
 [BridgeSendKind.Channel]: SettingsLogAction.DesignSent,
 [BridgeSendKind.Webhook]: SettingsLogAction.DesignSent,
 [BridgeSendKind.Edit]: SettingsLogAction.DesignEdited,
};

export async function sendDesign(this: SettingsPlugin, args: SendArgs): Promise<BridgeSent> {
 const table = designTableOf(args.setting);
 const resolved = liveSchema.call(this, args.guildId, args.setting);
 const json = await table.check.call(this, args.guildId, args.json);
 const payload = await table.payload.call(this, args.guildId, json, args.content);
 const api = await resolved.plugin.getAPI(args.guildId);
 const kind = args.target.kind as BridgeSendKind;
 const sent = await targets[kind].call(new DesignSend(this, api, payload, args));
 void postSettingsLog.call(this, args.guildId, {
  action: logActions[kind],
  userId: args.userId,
  setting: args.setting,
  ...sent,
 });
 return sent;
}

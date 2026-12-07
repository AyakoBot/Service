import { RequestHandlerError } from '@ayako/api';

import type Client from '../../../Classes/Client.js';
import {
 arm,
 dataKey,
 disarm,
 isArmed,
 scanDataKeys,
 stripDataPrefix,
 stripMarkerPrefix,
} from '../../../Util/schedule.js';
import type SuggestionsPlugin from '../Plugin.js';

const keyPrefix = 'suggestions:del:';
const origin = 'Suggestions';

const delKey = (guildId: string, channelId: string, messageId: string) =>
 `${keyPrefix}${guildId}:${channelId}:${messageId}`;

const parseDelKey = (
 key: string,
): { guildId: string; channelId: string; messageId: string } | null => {
 if (!key.startsWith(keyPrefix)) return null;
 const [guildId, channelId, messageId] = key.slice(keyPrefix.length).split(':');
 return guildId && channelId && messageId ? { guildId, channelId, messageId } : null;
};

export default class SuggestionCleanup {
 plugin: SuggestionsPlugin;
 client: Client;

 constructor(plugin: SuggestionsPlugin) {
  this.plugin = plugin;
  this.client = plugin.client;
 }

 arm = async (guildId: string, channelId: string, messageId: string, seconds: number) => {
  await arm.call(this.client, delKey(guildId, channelId, messageId), '1', seconds);
 };

 del = async (guildId: string, channelId: string, messageId: string) => {
  await disarm.call(this.client, delKey(guildId, channelId, messageId));
  await this.client.db.client.suggestion
   .deleteMany({ where: { message: messageId } })
   .catch((error: Error) => this.plugin.nonFatalError(error, 'del suggestion delete'));

  const api = await this.plugin.api(guildId);
  const res = await api.channels.deleteMessage(channelId, messageId, {
   origin,
   reason: 'Deleting resolved suggestion',
  });
  if (res instanceof RequestHandlerError) this.plugin.nonFatalError(res, 'del message delete');
 };

 onScheduleExpired = async (rawKey: string) => {
  if (!this.plugin.isEnabled()) return;

  const parsed = parseDelKey(stripMarkerPrefix(rawKey));
  if (!parsed) return;

  await this.del(parsed.guildId, parsed.channelId, parsed.messageId).catch((error: Error) =>
   this.plugin.nonFatalError(error, 'onScheduleExpired'),
  );
 };

 reconcile = async () => {
  if (!this.client.cache.scheduleDb) return;

  const dataKeys = await scanDataKeys.call(this.client, `${dataKey(keyPrefix)}*`);
  for (const raw of dataKeys) {
   const key = stripDataPrefix(raw);
   if (await isArmed.call(this.client, key)) continue;

   const parsed = parseDelKey(key);
   if (!parsed) continue;
   await this.del(parsed.guildId, parsed.channelId, parsed.messageId).catch((error: Error) =>
    this.plugin.nonFatalError(error, 'reconcile del'),
   );
  }
 };
}

import { matches, withinReplyWindow, type BumpMessage } from '../../Classes/Providers.js';
import { origin } from '../../Classes/Routes.js';
import type BumpRemindersPlugin from '../../Plugin.js';

const replyDeleteDelaySeconds = 5;

export default async function (this: BumpRemindersPlugin, data: BumpMessage) {
 if (!data.guild_id || !data.author.bot || !withinReplyWindow(data)) return;

 const candidates = await this.bumps.activeForBot(data.guild_id, data.author.id);
 const matched = candidates.filter((setting) => matches(setting, data));
 if (!matched.length) return;

 for (const setting of matched) {
  await this.bumps.bumped(setting, data.channel_id);
 }

 const api = await this.getAPI(data.guild_id);
 await api.channels.addMessageReaction(
  data.guild_id,
  data.channel_id,
  data.id,
  { main: '✅', alt: '✅' },
  { origin, reason: 'Bump registered' },
 );

 if (!matched.some((setting) => setting.deleteReply)) return;
 await this.client.messageDeletes.later(
  {
   plugin: this.name,
   guildId: data.guild_id,
   channelId: data.channel_id,
   messageIds: [data.id],
   reason: 'Bump confirmation cleanup',
  },
  replyDeleteDelaySeconds,
 );
}

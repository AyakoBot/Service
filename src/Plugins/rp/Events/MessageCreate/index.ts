import type { GatewayDispatchEvents } from '@discordjs/core';

import constants from '../../../../Classes/Constants.js';
import type { ExtractPayload } from '../../../../Types/gateway.js';
import { interactions } from '../../Constants/interactions.js';
import type RPPlugin from '../../Plugin.js';
import checkCommandPermissions from '../../Util/checkCommandPermissions.js';
import sendTransientError from '../../Util/sendTransientError.js';

const STANDARD_PREFIX = 'h!';

const startsWithCaseInsensitive = (content: string, prefix: string): boolean =>
 content.toLowerCase().startsWith(prefix.toLowerCase());

const isMentionToken = (word: string): boolean => word.startsWith('<@') && word.endsWith('>');

const stripMentionTokens = (words: string[]): string =>
 words.filter((word) => word.length > 0 && !isMentionToken(word)).join(' ');

export default async function (
 this: RPPlugin,
 data: ExtractPayload<GatewayDispatchEvents.MessageCreate>,
) {
 if (!data.guild_id || data.author.bot) return;
 const guildId = data.guild_id;

 const row = await this.client.db.client.rPSetting.findFirst({ where: { guild: guildId } });
 if (row?.active === false) return;

 const prefix =
  row?.prefix && startsWithCaseInsensitive(data.content, row.prefix)
   ? row.prefix
   : startsWithCaseInsensitive(data.content, STANDARD_PREFIX)
     ? STANDARD_PREFIX
     : null;
 if (!prefix) return;

 const [word, ...restWords] = data.content.slice(prefix.length).trim().split(/\s+/);
 const name = (word ?? '').toLowerCase();
 if (!interactions.find((c) => c.name === name)) return;

 const channelId = data.channel_id;
 const origin = this.name;

 const { can, debugNum } = await checkCommandPermissions.call(
  this,
  { guildId, authorId: data.author.id, channelId },
  name,
 );

 if (debugNum === 1) {
  const api = await this.getAPI(guildId);
  const emotes = this.client.emojis.for(api);

  await api.channels.addMessageReaction(
   guildId,
   channelId,
   data.id,
   { main: constants.formatters.getEmoteIdentifier(emotes.cross), alt: '❌' },
   { origin, reason: 'RP command has no installed slash command' },
  );
  return;
 }

 if (!can) {
  const t = await this.t(guildId);

  await sendTransientError.call(this, {
   content: t.base.permissions.error.you(),
   channelId,
   guildId,
   triggerId: data.id,
   origin,
   reason: 'RP command permission denied',
  });
  return;
 }

 await this.engine.handleMessage(data, name, stripMentionTokens(restWords));
}

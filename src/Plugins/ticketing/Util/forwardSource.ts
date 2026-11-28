import type { RMessage } from '@ayako/utility';
import { MessageReferenceType, type APIMessageReference } from 'discord-api-types/v10';

import type Client from '../../../Classes/Client.js';
import constants from '../../../Classes/Constants.js';

interface ForwardSourceLabels {
 forwardedFromSource: (vars: { source: string }) => string;
 forwardedSourceChannel: (vars: { channel: string; server: string }) => string;
 forwardedSourceDm: () => string;
 forwardedSourceServer: () => string;
}

const escapeLinkText = (text: string) => text.replace(/[[\]]/g, '\\$&');

const placeNames = async function (this: Client, guildId: string, channelId: string) {
 const [guild, channel, thread] = await Promise.all([
  this.cache.guilds.get(guildId),
  this.cache.channels.get(channelId),
  this.cache.threads.get(channelId),
 ]);

 return { server: guild?.name ?? null, channel: channel?.name ?? thread?.name ?? null };
};

const sourceText = async function (
 this: Client,
 ref: APIMessageReference,
 labels: ForwardSourceLabels,
) {
 if (!ref.guild_id) return labels.forwardedSourceDm();

 const { server, channel } = await placeNames.call(this, ref.guild_id, ref.channel_id);
 if (server && channel) {
  return labels.forwardedSourceChannel({
   channel: escapeLinkText(channel),
   server: escapeLinkText(server),
  });
 }

 return server ? escapeLinkText(server) : labels.forwardedSourceServer();
};

export default async function forwardSourceLabel(
 this: Client,
 msg: Pick<RMessage, 'message_reference'>,
 labels: ForwardSourceLabels,
): Promise<string | null> {
 const ref = msg.message_reference;
 if (ref?.type !== MessageReferenceType.Forward || !ref.message_id) return null;

 const url = constants.formatters.msgURL(ref.guild_id, ref.channel_id, ref.message_id);
 const text = await sourceText.call(this, ref, labels);

 return labels.forwardedFromSource({ source: `[${text}](${url})` });
}

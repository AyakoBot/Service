import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import type RPPlugin from '../Plugin.js';

const errorLifetimeSeconds = 10;

export default async function sendTransientError(
 this: RPPlugin,
 options: {
  content: string;
  channelId: string;
  guildId: string;
  triggerId: string;
  origin: string;
  reason: string;
 },
): Promise<void> {
 const { content, channelId, guildId, triggerId, origin, reason } = options;

 const sent = await new MessagePayload(this.client, { origin, reason })
  .setContent(content)
  .addSendTo({ channel: channelId, guildId })
  .send();

 await this.client.messageDeletes.later(
  {
   plugin: this.name,
   guildId,
   channelId,
   messageIds: [sent[0]?.id, triggerId].filter((id): id is string => Boolean(id)),
   reason: `${reason} cleanup`,
  },
  errorLifetimeSeconds,
 );
}

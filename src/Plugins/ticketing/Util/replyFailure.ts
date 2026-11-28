/* eslint-disable @typescript-eslint/naming-convention */
import { RequestHandlerError } from '@ayako/api';
import type { TicketSetting } from '@ayako/database';

import type TicketPlugin from '../Plugin.js';

export default async function (
 this: TicketPlugin,
 settings: Pick<TicketSetting, 'guild' | 'botToken'>,
 { id, channel_id }: { id: string; channel_id: string },
 content: string,
) {
 const api = await this.getAPI(settings.guild, settings.botToken);
 const reply = await api.channels.createMessage(
  channel_id,
  {
   content,
   message_reference: { message_id: id, fail_if_not_exists: false },
   allowed_mentions: { parse: [] },
  },
  { origin: this.name, reason: 'Telling staff a message was not delivered' },
 );

 if (reply instanceof RequestHandlerError) this.nonFatalError(reply, 'replyFailure');
}

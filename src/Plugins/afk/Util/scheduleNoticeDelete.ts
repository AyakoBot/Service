import type { RMessage } from '@ayako/utility';
import type { APIMessage } from 'discord-api-types/v10';

import type AFKPlugin from '../Plugin.js';

const noticeLifetimeMs = 10000;

export const scheduleNoticeDelete = function (
 this: AFKPlugin,
 notice: APIMessage | RMessage | undefined,
 guildId: string,
 reason: string,
 lifetimeMs = noticeLifetimeMs,
) {
 if (!notice) return;

 this.client.messageDeletes
  .later(
   { plugin: this.name, guildId, channelId: notice.channel_id, messageIds: [notice.id], reason },
   lifetimeMs / 1000,
  )
  .catch((error: Error) => this.nonFatalError(error, 'scheduleNoticeDelete'));
};

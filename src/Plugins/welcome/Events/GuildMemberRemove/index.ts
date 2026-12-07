import type { GatewayDispatchEvents } from '@discordjs/core';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import type WelcomePlugin from '../../Plugin.js';
import { queueGoodbye } from '../../Util/leave.js';
import { consumePendingMarker } from '../../Util/pendingMarker.js';

export default async function (
 this: WelcomePlugin,
 data: ExtractPayload<GatewayDispatchEvents.GuildMemberRemove>,
) {
 const wasPending = await consumePendingMarker.call(this, data.guild_id, data.user.id);
 if (wasPending) return;

 await queueGoodbye.call(this, data.guild_id, data.user);
}

import type { GatewayDispatchEvents } from '@discordjs/core';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import type BoostersPlugin from '../../Plugin.js';
import { boostEnded } from '../../Util/boostChange.js';

export default async function (
 this: BoostersPlugin,
 data: ExtractPayload<GatewayDispatchEvents.GuildMemberRemove>,
) {
 await boostEnded.call(this, data.guild_id, data.user.id, { thank: false });
}

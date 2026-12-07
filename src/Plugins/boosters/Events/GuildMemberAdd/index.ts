import type { GatewayDispatchEvents } from '@discordjs/core';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import type BoostersPlugin from '../../Plugin.js';
import { boostStarted } from '../../Util/boostChange.js';

export default async function (
 this: BoostersPlugin,
 data: ExtractPayload<GatewayDispatchEvents.GuildMemberAdd>,
) {
 if (!data.user) return;
 if (!data.premium_since) return;

 await boostStarted.call(this, data.guild_id, data.user.id, data.premium_since, {
  announce: false,
 });
}

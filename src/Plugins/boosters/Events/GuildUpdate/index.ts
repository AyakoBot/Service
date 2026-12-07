import type { GatewayDispatchEvents } from '@discordjs/core';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import type BoostersPlugin from '../../Plugin.js';

export default async function (
 this: BoostersPlugin,
 data: ExtractPayload<GatewayDispatchEvents.GuildUpdate>,
) {
 const settings = await this.boosters.settingsFor(data.id);
 if (!settings) return;

 await this.announcer.levelChanged(settings, Number(data.premium_tier));
}

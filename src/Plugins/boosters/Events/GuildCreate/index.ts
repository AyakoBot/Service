import type { GatewayDispatchEvents } from '@discordjs/core';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import type BoostersPlugin from '../../Plugin.js';

export default async function (
 this: BoostersPlugin,
 data: ExtractPayload<GatewayDispatchEvents.GuildCreate>,
) {
 if (data.unavailable) return;

 await this.ledger.reconcile(data.id);
}

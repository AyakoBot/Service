import type { GatewayDispatchEvents } from '@discordjs/core';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import type RPPlugin from '../../Plugin.js';

export default async function (
 this: RPPlugin,
 data: ExtractPayload<GatewayDispatchEvents.GuildCreate>,
) {
 if (data.unavailable) return;

 const existing = await this.client.db.client.rPSetting.findFirst({
  where: { guild: data.id },
 });
 if (existing) return;

 await this.client.db.client.rPSetting.upsert({
  where: { id: data.id },
  create: { id: data.id, guild: data.id },
  update: {},
 });
 await this.installer.install(data.id);
}

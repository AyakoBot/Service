import type { GatewayDispatchEvents } from '@discordjs/core';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import { memberDiff } from '../../../../Util/memberDiff.js';
import type BoostersPlugin from '../../Plugin.js';
import { boostEnded, boostStarted } from '../../Util/boostChange.js';

export default async function (
 this: BoostersPlugin,
 data: ExtractPayload<GatewayDispatchEvents.GuildMemberUpdate>,
) {
 const diff = await memberDiff.call(this.client, data);

 if (diff.boostStarted) {
  await boostStarted.call(this, data.guild_id, data.user.id, data.premium_since);
  return;
 }

 if (diff.boostEnded) await boostEnded.call(this, data.guild_id, data.user.id);
}

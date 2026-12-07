import { type APIMessageComponentInteraction } from 'discord-api-types/v10';

import ephemeralNote, { editOriginal } from '../../Util/respond.js';
import { renderPayoutGraph } from '../../../../Util/payoutGraph.js';
import type EconomyPlugin from '../../Plugin.js';
import { curveTitle, recurringNotes, recurringReward } from '../../Util/recurringReward.js';

export default async function (
 this: EconomyPlugin,
 cmd: APIMessageComponentInteraction,
 rowId: string,
): Promise<void> {
 const guildId = cmd.guild_id;
 if (!guildId) return;

 const t = await this.t(guildId);

 const row = await recurringReward.call(this, guildId, rowId);

 if (typeof row === 'string') {
  ephemeralNote.call(this, cmd, recurringNotes[row](t));

  return;
 }

 const buffer = await renderPayoutGraph(
  row.recurringAmount,
  row.curveModifier,
  row.curve,
  curveTitle.call(this, t, row),
 );

 await editOriginal.call(this, cmd, {
  files: [{ name: 'payout-curve.png', data: buffer, contentType: 'image/png' }],
 });
}

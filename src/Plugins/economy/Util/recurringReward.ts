import type { EconomyRoleReward, PayoutCurve } from '@ayako/database';

import { assertDashboardAccess } from '../../../Util/dashboardAccess.js';
import { payoutSeries } from '../../../Util/payoutCurve.js';
import { BridgeError } from '../../settings/Util/bridgeGuard.js';
import type EconomyPlugin from '../Plugin.js';
import type { EconomyTranslator } from '../Plugin.js';

export enum RecurringRefusal {
 Missing = 'missing',
 NotRecurring = 'notRecurring',
}

export type CurvePreview = {
 title: string;
 curve: PayoutCurve;
 base: number;
 modifier: number;
 points: number[];
};

export const recurringNotes: Record<RecurringRefusal, (t: EconomyTranslator) => string> = {
 [RecurringRefusal.Missing]: (t) => t.shop.missing(),
 [RecurringRefusal.NotRecurring]: (t) => t.settings.rewards.previewNeedsRecurring(),
};

const recurringRefusals: Record<RecurringRefusal, { status: number; message: string }> = {
 [RecurringRefusal.Missing]: { status: 404, message: 'Unknown row' },
 [RecurringRefusal.NotRecurring]: { status: 409, message: 'No recurring payout' },
};

export const recurringReward = async function (
 this: EconomyPlugin,
 guildId: string,
 rowId: string,
): Promise<EconomyRoleReward | RecurringRefusal> {
 const row = await this.client.db.client.economyRoleReward.findFirst({
  where: { id: rowId, guild: guildId },
 });
 if (!row) return RecurringRefusal.Missing;

 return row.payEvery <= 0 || row.recurringAmount <= 0 ? RecurringRefusal.NotRecurring : row;
};

export const curveTitle = function (
 this: EconomyPlugin,
 t: EconomyTranslator,
 row: EconomyRoleReward,
): string {
 return t.settings.rewards.previewTitle({
  base: String(row.recurringAmount),
  curve: t.settings.rewards.curves[row.curve](),
  modifier: String(row.curveModifier),
 });
};

export const payoutCurvePreview = async function (
 this: EconomyPlugin,
 guildId: string,
 userId: string,
 rowId: string,
): Promise<CurvePreview> {
 if (typeof rowId !== 'string' || !rowId) throw new BridgeError(400, 'Invalid request');
 await assertDashboardAccess.call(this, guildId, userId);

 const t = await this.t(guildId);
 const row = await recurringReward.call(this, guildId, rowId);
 if (typeof row === 'string') {
  const { status, message } = recurringRefusals[row];
  throw new BridgeError(status, message, undefined, recurringNotes[row](t));
 }

 return {
  title: curveTitle.call(this, t, row),
  curve: row.curve,
  base: row.recurringAmount,
  modifier: row.curveModifier,
  points: payoutSeries(row.recurringAmount, row.curve, row.curveModifier),
 };
};

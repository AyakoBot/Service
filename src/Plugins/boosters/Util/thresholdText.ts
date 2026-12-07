import type { BoosterRole } from '@ayako/database';

import type { BoostersTranslator } from '../Plugin.js';

import { thresholdOf } from './boostDays.js';

export const thresholdText = (days: number, t: BoostersTranslator): string => {
 const { unit, amount } = thresholdOf(days);
 const forms = t.units[unit];

 return amount === 1 ? forms.one() : forms.other({ amount: String(amount) });
};

export const tierSpan = (tier: Pick<BoosterRole, 'days' | 'basis'>, t: BoostersTranslator) =>
 t.editors.tiers.span[tier.basis]({ threshold: thresholdText(Number(tier.days), t) });

export const tierLabel = (tier: Pick<BoosterRole, 'days' | 'basis'>, t: BoostersTranslator) =>
 Number(tier.days) === 0
  ? t.editors.tiers.onFirstBoost()
  : t.editors.tiers.after({ span: tierSpan(tier, t) });

import type BoostersPlugin from '../Plugin.js';

import { boostStats, graceOf } from './boostDays.js';

export interface BoostStartOptions {
 announce?: boolean;
}

export interface BoostEndOptions {
 thank?: boolean;
}

export const boostStarted = async function (
 this: BoostersPlugin,
 guildId: string,
 userId: string,
 premiumSince: string | null | undefined,
 opts: BoostStartOptions = {},
): Promise<void> {
 const settings = await this.boosters.settingsFor(guildId);
 if (!settings) return;

 if (!(await this.ledger.started(guildId, userId, premiumSince))) return;

 const intervals = await this.ledger.intervals(guildId, userId);
 const stats = boostStats(intervals, Date.now(), graceOf(settings));
 const returning = intervals.some((row) => row.end !== null);

 await this.logs.boostStarted(settings, userId);
 if (opts.announce !== false) {
  await this.announcer.boostStarted(settings, userId, returning, stats);
 }

 await this.boosters.apply(guildId, userId, { settings });
};

export const boostEnded = async function (
 this: BoostersPlugin,
 guildId: string,
 userId: string,
 opts: BoostEndOptions = {},
): Promise<void> {
 const settings = await this.boosters.settingsFor(guildId);
 if (!settings) return;

 if (!(await this.ledger.ended(guildId, userId))) return;

 await this.logs.boostEnded(settings, userId);

 if (opts.thank !== false) {
  const intervals = await this.ledger.intervals(guildId, userId);
  await this.announcer.thank(settings, userId, boostStats(intervals, Date.now(), graceOf(settings)));
 }

 await this.boosters.apply(guildId, userId, { settings });
};

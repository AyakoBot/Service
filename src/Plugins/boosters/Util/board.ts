import type { TierBasis } from '@ayako/database';

import { leaderboardLimit } from '../constants.js';
import type BoostersPlugin from '../Plugin.js';

import { graceOf, rankBoosters, type BoardEntry } from './boostDays.js';

export type BoardPosition = { position: number; days: number };

export const graceFor = async function (this: BoostersPlugin, guildId: string): Promise<number> {
 const row = await this.client.db.client.boosterRoleSettings.findUnique({ where: { id: guildId } });
 return row ? graceOf(row) : 0;
};

export const boardOf = async function (
 this: BoostersPlugin,
 guildId: string,
 basis: TierBasis,
 userId: string,
): Promise<{ top: BoardEntry[]; own: BoardPosition | null }> {
 const rows = await this.client.db.client.boostTracker.findMany({
  where: { guild: guildId },
 });

 const ranked = rankBoosters(rows, Date.now(), basis, await graceFor.call(this, guildId));
 const ownIndex = ranked.findIndex((entry) => entry.userId === userId);

 return {
  top: ranked.slice(0, leaderboardLimit),
  own: ownIndex === -1 ? null : { position: ownIndex + 1, days: ranked[ownIndex].days },
 };
};

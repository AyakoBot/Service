import { RoleLifetime, RoleMode, TierBasis } from '@ayako/database';

export const dayMs = 86400000;
export const monthDays = 30;
export const announceSlackDays = 2;
export const discordPresetDays = [1, 2, 3, 6, 9, 12, 15, 18, 24].map((months) => months * monthDays);

export type DecimalLike = number | { toString(): string };

export interface BoostIntervalRow {
 start: DecimalLike;
 end: DecimalLike | null;
}

export interface BoostInterval {
 start: number;
 end: number | null;
}

export interface BoostRun {
 start: number;
 end: number;
 open: boolean;
}

export interface CurrentRun {
 start: number;
 days: number;
}

export interface BoostStats {
 totalDays: number;
 longestRunDays: number;
 run: CurrentRun | null;
 boosted: boolean;
}

export interface TierRow {
 id: string;
 days: DecimalLike;
 roles: string[];
 basis: TierBasis;
 lifetime: RoleLifetime;
}

export interface TierPlan {
 add: string[];
 remove: string[];
}

export interface BoardRow extends BoostIntervalRow {
 user: string;
}

export interface BoardEntry {
 userId: string;
 days: number;
 since: number | null;
}

export enum ThresholdUnit {
 Days = 'days',
 Months = 'months',
}

export interface Threshold {
 unit: ThresholdUnit;
 amount: number;
}

export const toInterval = (row: BoostIntervalRow): BoostInterval => ({
 start: Number(row.start),
 end: row.end === null ? null : Number(row.end),
});

const clipped = (rows: BoostIntervalRow[], now: number): BoostRun[] =>
 rows
  .map(toInterval)
  .map((interval) => ({
   start: interval.start,
   end: Math.min(interval.end ?? now, now),
   open: interval.end === null,
  }))
  .filter((run) => (run.open ? run.start <= now : run.end > run.start))
  .sort((a, b) => a.start - b.start);

export const mergeRuns = (rows: BoostIntervalRow[], now: number, gapMs = 0): BoostRun[] =>
 clipped(rows, now).reduce<BoostRun[]>((runs, next) => {
  const last = runs.at(-1);
  if (!last || next.start - last.end > gapMs) return [...runs, { ...next }];

  last.end = Math.max(last.end, next.end);
  last.open = last.open || next.open;
  return runs;
 }, []);

const toDays = (ms: number): number => Math.floor(ms / dayMs);

const lengthOf = (run: BoostRun): number => run.end - run.start;

export const totalDays = (rows: BoostIntervalRow[], now: number): number =>
 toDays(mergeRuns(rows, now).reduce((sum, run) => sum + lengthOf(run), 0));

export const boostStats = (rows: BoostIntervalRow[], now: number, graceDays: number): BoostStats => {
 const runs = mergeRuns(rows, now, graceDays * dayMs);
 const open = runs.find((run) => run.open);

 return {
  totalDays: totalDays(rows, now),
  longestRunDays: toDays(Math.max(0, ...runs.map(lengthOf))),
  run: open ? { start: open.start, days: toDays(lengthOf(open)) } : null,
  boosted: runs.length > 0,
 };
};

export const graceOf = (settings: { runGrace: number }): number => Math.max(0, settings.runGrace);

export const tierDays = (
 tier: Pick<TierRow, 'basis' | 'lifetime'>,
 stats: BoostStats,
): number => {
 if (tier.basis === TierBasis.total) return stats.totalDays;
 return tier.lifetime === RoleLifetime.boosting ? (stats.run?.days ?? 0) : stats.longestRunDays;
};

export const tierEligible = (tier: TierRow, stats: BoostStats): boolean =>
 stats.boosted &&
 tier.roles.length > 0 &&
 Number(tier.days) <= tierDays(tier, stats) &&
 (tier.lifetime === RoleLifetime.forever || stats.run !== null);

const rolesOf = (rows: TierRow[]): Set<string> => new Set(rows.flatMap((row) => row.roles));

const highest = (rows: TierRow[]): TierRow =>
 rows.reduce((a, b) => (Number(b.days) > Number(a.days) ? b : a));

export const selectTiers = (
 rows: TierRow[],
 stats: BoostStats,
 mode: RoleMode,
 held: Set<string>,
): TierPlan => {
 const eligible = rows.filter((row) => tierEligible(row, stats));
 const lapsed = rows.filter(
  (row) => row.lifetime === RoleLifetime.boosting && !eligible.includes(row),
 );
 const top = mode === RoleMode.replace && eligible.length ? highest(eligible) : null;
 const keep = rolesOf(top ? [top] : eligible);
 const drop = rolesOf([...lapsed, ...(top ? eligible.filter((row) => row !== top) : [])]);

 return {
  add: [...keep].filter((roleId) => !held.has(roleId)),
  remove: [...drop].filter((roleId) => held.has(roleId) && !keep.has(roleId)),
 };
};

export const rankBoosters = (
 rows: BoardRow[],
 now: number,
 basis: TierBasis,
 graceDays: number,
): BoardEntry[] => {
 const byUser = new Map<string, BoardRow[]>();
 rows.forEach((row) => byUser.set(row.user, [...(byUser.get(row.user) ?? []), row]));

 return [...byUser]
  .map(([userId, intervals]) => {
   const stats = boostStats(intervals, now, graceDays);
   const days = basis === TierBasis.run ? (stats.run?.days ?? 0) : stats.totalDays;

   return { userId, days, since: stats.run?.start ?? null };
  })
  .filter((entry) => basis === TierBasis.total || entry.since !== null)
  .sort((a, b) => b.days - a.days || a.userId.localeCompare(b.userId));
};

export const ledgerIsCurrent = (open: BoostIntervalRow[], start: number): boolean =>
 open.length === 1 && Number(open[0].start) === start;

export const tierPlanIsNoop = (plan: TierPlan): boolean => !plan.add.length && !plan.remove.length;

export const parseThreshold = (input: string): number | null => {
 const match = /^(\d+)\s*(m|mo|months?)?$/i.exec(input.trim());
 if (!match) return null;

 const amount = Number(match[1]);
 if (!Number.isSafeInteger(amount)) return null;

 return match[2] ? amount * monthDays : amount;
};

export const thresholdOf = (days: number): Threshold =>
 days >= monthDays && days % monthDays === 0
  ? { unit: ThresholdUnit.Months, amount: days / monthDays }
  : { unit: ThresholdUnit.Days, amount: days };

export const monthsOf = (days: number): number => Math.floor(days / monthDays);

export const monthKey = (run: CurrentRun): string => `${run.start}:${monthsOf(run.days)}`;

export const crossedRecently = (tier: TierRow, stats: BoostStats): boolean =>
 tierDays(tier, stats) - Number(tier.days) <= announceSlackDays;

export const monthCrossedRecently = (run: CurrentRun): boolean =>
 run.days - monthsOf(run.days) * monthDays <= announceSlackDays;

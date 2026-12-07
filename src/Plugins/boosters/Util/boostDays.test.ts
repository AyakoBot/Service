import assert from 'node:assert';
import { test } from 'node:test';

import { RoleLifetime, RoleMode, TierBasis } from '@ayako/database';

import {
 boostStats,
 crossedRecently,
 dayMs,
 discordPresetDays,
 ledgerIsCurrent,
 monthCrossedRecently,
 parseThreshold,
 rankBoosters,
 selectTiers,
 thresholdOf,
 ThresholdUnit,
 tierEligible,
 tierPlanIsNoop,
 toInterval,
 totalDays,
 type BoostStats,
 type TierRow,
} from './boostDays.js';

const now = 1700000000000;
const twoHours = 7200000;

const decimal = (value: number) => ({ toString: () => String(value) });

const tier = (
 id: string,
 days: number,
 roles: string[],
 basis: TierBasis = TierBasis.total,
 lifetime: RoleLifetime = RoleLifetime.forever,
): TierRow => ({ id, days, roles, basis, lifetime });

const at = (days: number): BoostStats => ({
 totalDays: days,
 longestRunDays: days,
 run: { start: now - days * dayMs, days },
 boosted: true,
});

const lapsed = (days: number): BoostStats => ({
 totalDays: days,
 longestRunDays: days,
 run: null,
 boosted: true,
});

const tiers = [
 tier('a', 0, ['r0']),
 tier('b', 7, ['r7']),
 tier('c', 30, ['r30']),
 tier('d', 90, ['r90']),
];

test('ten short intervals sum to milliseconds and floor once, producing no phantom days', () => {
 const rows = Array.from({ length: 10 }, (_, i) => ({
  start: now - (i + 1) * dayMs,
  end: now - (i + 1) * dayMs + twoHours,
 }));

 assert.equal(totalDays(rows, now), 0);
});

test('summed milliseconds floor once across many partial intervals', () => {
 const rows = Array.from({ length: 3 }, (_, i) => ({
  start: now - (i + 1) * dayMs,
  end: now - (i + 1) * dayMs + 10 * 3600000,
 }));

 assert.equal(totalDays(rows, now), 1);
});

test('a stored 0 end is a closed interval, never an open one', () => {
 assert.equal(totalDays([{ start: 0, end: 0 }], now), 0);
});

test('a null end is the only open interval and accrues to now', () => {
 assert.equal(totalDays([{ start: now - 5 * dayMs, end: null }], now), 5);
});

test('a future start does not yield positive days', () => {
 assert.equal(totalDays([{ start: now + 10 * dayMs, end: null }], now), 0);
});

test('a future start does not subtract from other intervals', () => {
 const rows = [
  { start: now - 4 * dayMs, end: now },
  { start: now + 10 * dayMs, end: null },
 ];

 assert.equal(totalDays(rows, now), 4);
});

test('overlapping intervals count their shared days once', () => {
 const rows = [
  { start: now - 15 * dayMs, end: now - 5 * dayMs },
  { start: now - 10 * dayMs, end: now },
 ];

 assert.equal(totalDays(rows, now), 15);
});

test('toInterval reads Decimal-like values and preserves a null end', () => {
 assert.deepEqual(toInterval({ start: decimal(5), end: decimal(9) }), { start: 5, end: 9 });
 assert.deepEqual(toInterval({ start: 5, end: null }), { start: 5, end: null });
 assert.deepEqual(toInterval({ start: 5, end: 0 }), { start: 5, end: 0 });
});

test('a gap within the grace window keeps the run going', () => {
 const rows = [
  { start: now - 20 * dayMs, end: now - 12 * dayMs },
  { start: now - 10 * dayMs, end: null },
 ];

 assert.deepEqual(boostStats(rows, now, 3).run, { start: now - 20 * dayMs, days: 20 });
 assert.deepEqual(boostStats(rows, now, 1).run, { start: now - 10 * dayMs, days: 10 });
 assert.equal(boostStats(rows, now, 1).totalDays, 18);
});

test('the longest run survives after boosting stops', () => {
 const stats = boostStats([{ start: now - 100 * dayMs, end: now - 40 * dayMs }], now, 3);

 assert.equal(stats.run, null);
 assert.equal(stats.longestRunDays, 60);
 assert.equal(stats.totalDays, 60);
 assert.equal(stats.boosted, true);
});

test('a boost that starts right now is already a run', () => {
 const stats = boostStats([{ start: now, end: null }], now, 3);

 assert.deepEqual(stats.run, { start: now, days: 0 });
});

test('nobody who never boosted is boosted', () => {
 assert.equal(boostStats([], now, 3).boosted, false);
 assert.equal(boostStats([{ start: now + dayMs, end: null }], now, 3).boosted, false);
});

test('a run tier kept forever counts the longest run, so it survives a break', () => {
 const kept = tier('r', 30, ['rr'], TierBasis.run, RoleLifetime.forever);
 const whileBoosting = tier('w', 30, ['rw'], TierBasis.run, RoleLifetime.boosting);

 assert.equal(tierEligible(kept, lapsed(60)), true);
 assert.equal(tierEligible(whileBoosting, lapsed(60)), false);
 assert.equal(tierEligible(whileBoosting, at(60)), true);
});

test('a run tier uses the run, not the total', () => {
 const stats: BoostStats = { totalDays: 90, longestRunDays: 10, run: null, boosted: true };

 assert.equal(tierEligible(tier('r', 30, ['rr'], TierBasis.run), stats), false);
 assert.equal(tierEligible(tier('t', 30, ['rt']), stats), true);
});

test('a tier without roles is never eligible', () => {
 assert.equal(tierEligible(tier('p', 0, []), at(400)), false);
});

test('a days = 0 tier needs at least one boost', () => {
 const never: BoostStats = { totalDays: 0, longestRunDays: 0, run: null, boosted: false };

 assert.equal(tierEligible(tier('a', 0, ['r0']), never), false);
});

test('rankBoosters merges a user every interval and ranks by summed days descending', () => {
 const rows = [
  { user: 'u1', start: now - 3 * dayMs, end: now - 2 * dayMs },
  { user: 'u1', start: now - dayMs, end: null },
  { user: 'u2', start: now - 10 * dayMs, end: now - 5 * dayMs },
 ];

 assert.deepEqual(rankBoosters(rows, now, TierBasis.total, 0), [
  { userId: 'u2', days: 5, since: null },
  { userId: 'u1', days: 2, since: now - dayMs },
 ]);
});

test('rankBoosters by run lists only current boosters, longest run first', () => {
 const rows = [
  { user: 'u1', start: now - 50 * dayMs, end: now - 40 * dayMs },
  { user: 'u2', start: now - 5 * dayMs, end: null },
  { user: 'u3', start: now - 9 * dayMs, end: null },
 ];

 assert.deepEqual(rankBoosters(rows, now, TierBasis.run, 3), [
  { userId: 'u3', days: 9, since: now - 9 * dayMs },
  { userId: 'u2', days: 5, since: now - 5 * dayMs },
 ]);
});

test('rankBoosters breaks a tie on user id ascending', () => {
 const rows = [
  { user: 'b', start: now - dayMs, end: now },
  { user: 'a', start: now - dayMs, end: now },
 ];

 assert.deepEqual(
  rankBoosters(rows, now, TierBasis.total, 0).map((entry) => entry.userId),
  ['a', 'b'],
 );
});

test('rankBoosters ranks a user beyond the rendered top slice', () => {
 const rows = Array.from({ length: 40 }, (_, i) => ({
  user: `u${i}`,
  start: now - (40 - i) * dayMs,
  end: null,
 }));
 const ranked = rankBoosters(rows, now, TierBasis.total, 0);

 assert.equal(ranked.length, 40);
 assert.equal(
  ranked.findIndex((entry) => entry.userId === 'u39'),
  39,
 );
});

test('a re-reported boostStarted at the same premium_since writes nothing', () => {
 assert.equal(ledgerIsCurrent([{ start: now, end: null }], now), true);
});

test('a dangling second open interval is not current and forces a write', () => {
 const open = [
  { start: now - dayMs, end: null },
  { start: now, end: null },
 ];

 assert.equal(ledgerIsCurrent(open, now), false);
});

test('no open interval and a shifted start are both not current', () => {
 assert.equal(ledgerIsCurrent([], now), false);
 assert.equal(ledgerIsCurrent([{ start: now - dayMs, end: null }], now), false);
});

test('stack mode grants every matched tier and removes nothing', () => {
 const plan = selectTiers(tiers, at(30), RoleMode.stack, new Set(['r0']));

 assert.deepEqual(plan.add, ['r7', 'r30']);
 assert.deepEqual(plan.remove, []);
});

test('replace mode keeps the highest matched tier and removes every superseded one', () => {
 const plan = selectTiers(tiers, at(30), RoleMode.replace, new Set(['r0', 'r7']));

 assert.deepEqual(plan.add, ['r30']);
 assert.deepEqual(plan.remove, ['r0', 'r7']);
});

test('replace mode removes a tier tied on days with the highest', () => {
 const tied = [tier('c', 30, ['r30']), tier('c2', 30, ['r30b'])];
 const plan = selectTiers(tied, at(30), RoleMode.replace, new Set(['r30', 'r30b']));

 assert.deepEqual(plan.add, []);
 assert.deepEqual(plan.remove, ['r30b']);
});

test('replace mode picks the highest threshold across both bases', () => {
 const mixed = [tier('t', 30, ['rt']), tier('r', 60, ['rr'], TierBasis.run)];
 const stats: BoostStats = { totalDays: 90, longestRunDays: 60, run: null, boosted: true };
 const plan = selectTiers(mixed, stats, RoleMode.replace, new Set(['rt']));

 assert.deepEqual(plan.add, ['rr']);
 assert.deepEqual(plan.remove, ['rt']);
});

test('a days = 0 tier applies on the first boost', () => {
 assert.deepEqual(selectTiers(tiers, at(0), RoleMode.stack, new Set()).add, ['r0']);
});

test('an unmatched tier yields an empty plan', () => {
 const plan = selectTiers([tier('b', 7, ['r7'])], at(3), RoleMode.replace, new Set(['r7']));

 assert.equal(tierPlanIsNoop(plan), true);
});

test('a forever tier keeps its roles even when no longer met', () => {
 const plan = selectTiers([tier('b', 7, ['r7'])], lapsed(3), RoleMode.stack, new Set(['r7']));

 assert.equal(tierPlanIsNoop(plan), true);
});

test('a while-boosting tier loses its roles when boosting stops', () => {
 const set = [tier('f', 7, ['rf']), tier('w', 7, ['rw'], TierBasis.total, RoleLifetime.boosting)];
 const plan = selectTiers(set, lapsed(30), RoleMode.stack, new Set(['rf', 'rw']));

 assert.deepEqual(plan.add, []);
 assert.deepEqual(plan.remove, ['rw']);
});

test('a role shared with a kept tier survives its while-boosting tier lapsing', () => {
 const set = [
  tier('f', 7, ['shared']),
  tier('w', 7, ['shared', 'rw'], TierBasis.total, RoleLifetime.boosting),
 ];
 const plan = selectTiers(set, lapsed(30), RoleMode.stack, new Set(['shared', 'rw']));

 assert.deepEqual(plan.remove, ['rw']);
});

test('a fully applied tier set is a no-op', () => {
 assert.equal(
  tierPlanIsNoop(selectTiers(tiers, at(90), RoleMode.replace, new Set(['r90']))),
  true,
 );
});

test('a partially applied tier is not a no-op', () => {
 const plan = selectTiers([tier('a', 0, ['r1', 'r2'])], at(5), RoleMode.stack, new Set(['r1']));

 assert.deepEqual(plan.add, ['r2']);
 assert.equal(tierPlanIsNoop(plan), false);
});

test('a partially stale replace tier still triggers cleanup', () => {
 const plan = selectTiers(tiers, at(90), RoleMode.replace, new Set(['r90', 'r30']));

 assert.deepEqual(plan.add, []);
 assert.deepEqual(plan.remove, ['r30']);
 assert.equal(tierPlanIsNoop(plan), false);
});

test('thresholds read as days or as 30-day months', () => {
 assert.equal(parseThreshold('90'), 90);
 assert.equal(parseThreshold(' 3m '), 90);
 assert.equal(parseThreshold('3 months'), 90);
 assert.equal(parseThreshold('1 Month'), 30);
 assert.equal(parseThreshold('0'), 0);
 assert.equal(parseThreshold('x'), null);
 assert.equal(parseThreshold('-1'), null);
 assert.equal(parseThreshold('2.5m'), null);
});

test('whole-month thresholds display as months', () => {
 assert.deepEqual(thresholdOf(90), { unit: ThresholdUnit.Months, amount: 3 });
 assert.deepEqual(thresholdOf(45), { unit: ThresholdUnit.Days, amount: 45 });
 assert.deepEqual(thresholdOf(0), { unit: ThresholdUnit.Days, amount: 0 });
});

test('the Discord preset mirrors the badge months', () => {
 assert.deepEqual(discordPresetDays, [30, 60, 90, 180, 270, 360, 450, 540, 720]);
});

test('a while-boosting run tier counts the current run, not an old one', () => {
 const stats: BoostStats = {
  totalDays: 61,
  longestRunDays: 60,
  run: { start: now - dayMs, days: 1 },
  boosted: true,
 };

 assert.equal(tierEligible(tier('w', 30, ['rw'], TierBasis.run, RoleLifetime.boosting), stats), false);
 assert.equal(tierEligible(tier('f', 30, ['rf'], TierBasis.run, RoleLifetime.forever), stats), true);
});

test('a tier crossed since the last sweep is announced, a long-met one is not', () => {
 const monthTier = tier('t', 30, ['rt']);

 assert.equal(crossedRecently(monthTier, at(31)), true);
 assert.equal(crossedRecently(monthTier, at(200)), false);
});

test('a month mark just passed is announced, one passed long ago is not', () => {
 assert.equal(monthCrossedRecently({ start: now, days: 61 }), true);
 assert.equal(monthCrossedRecently({ start: now, days: 75 }), false);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { PayoutCurve } from '@ayako/database';
import { PermissionFlagsBits } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import { payoutFor } from '../../../Util/payoutCurve.js';
import createTranslator from '../../../Util/translator.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import EconomyPlugin from '../Plugin.js';

import { RecurringRefusal, recurringReward } from './recurringReward.js';

const G = '1';
const OTHER_G = '2';
const ROW = 'r1';

const makePlugin = (opts: { guild?: string; payEvery?: number; recurringAmount?: number } = {}) => {
 const calls = { findFirst: [] as unknown[], guildPerms: [] as string[] };
 const row = {
  id: ROW,
  guild: opts.guild ?? G,
  payEvery: opts.payEvery ?? 3600,
  recurringAmount: opts.recurringAmount ?? 37,
  curve: PayoutCurve.cubic,
  curveModifier: 250,
 };

 const economyRoleReward = {
  findFirst: async (args: { where: { id: string; guild: string } }) => {
   calls.findFirst.push(args.where);
   return args.where.id === row.id && args.where.guild === row.guild ? row : null;
  },
 };
 const hydrator = {
  guildPerms: async (_guildId: string, userId: string) => {
   calls.guildPerms.push(userId);
   return userId === 'manager' ? PermissionFlagsBits.ManageGuild : 0n;
  },
 };
 const t = { ...createTranslator(en), base: createTranslator(base) };
 const client = { cache: { on: () => undefined }, db: { client: { economyRoleReward } } };
 const plugin = Object.assign(new EconomyPlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G,
  getAPI: async () => ({ guilds: { util: { hydrator } } }),
  t: async () => t,
 }) as unknown as EconomyPlugin;

 return { plugin, calls, t };
};

test('previews the saved curve as one payout per step', async () => {
 const { plugin, t } = makePlugin();

 assert.deepEqual(await plugin.payoutCurvePreview(G, 'manager', ROW), {
  title: t.settings.rewards.previewTitle({
   base: '37',
   curve: t.settings.rewards.curves[PayoutCurve.cubic](),
   modifier: '250',
  }),
  curve: PayoutCurve.cubic,
  base: 37,
  modifier: 250,
  points: Array.from({ length: 25 }, (_, index) =>
   payoutFor(37, PayoutCurve.cubic, 250, index + 1),
  ),
 });
});

test('refuses a reward of another server', async () => {
 const { plugin, calls } = makePlugin({ guild: OTHER_G });

 await assert.rejects(
  plugin.payoutCurvePreview(G, 'manager', ROW),
  refusal(404, 'Unknown row', 'That Reward no longer exists.'),
 );
 assert.deepEqual(calls.findFirst, [{ id: ROW, guild: G }]);
});

test('refuses a reward without a recurring payout', async () => {
 const noRecurring = refusal(
  409,
  'No recurring payout',
  'Set a recurring amount and an interval first.',
 );

 await assert.rejects(
  makePlugin({ payEvery: 0 }).plugin.payoutCurvePreview(G, 'manager', ROW),
  noRecurring,
 );
 await assert.rejects(
  makePlugin({ recurringAmount: 0 }).plugin.payoutCurvePreview(G, 'manager', ROW),
  noRecurring,
 );
});

test('refuses without Manage Server before reading the reward', async () => {
 const { plugin, calls } = makePlugin();

 await assert.rejects(
  plugin.payoutCurvePreview(G, 'member', ROW),
  refusal(403, 'Missing Manage Server', 'You need the Manage Server permission.'),
 );
 assert.deepEqual(calls.findFirst, []);
});

test('refuses a missing row id before any read', async () => {
 const { plugin, calls } = makePlugin();

 await assert.rejects(
  plugin.payoutCurvePreview(G, 'manager', undefined as never),
  refusal(400, 'Invalid request'),
 );
 assert.deepEqual(calls.guildPerms, []);
 assert.deepEqual(calls.findFirst, []);
});

test('the shared lookup returns the refusal reasons', async () => {
 assert.equal(
  await recurringReward.call(makePlugin({ guild: OTHER_G }).plugin, G, ROW),
  RecurringRefusal.Missing,
 );
 assert.equal(
  await recurringReward.call(makePlugin({ payEvery: 0 }).plugin, G, ROW),
  RecurringRefusal.NotRecurring,
 );
});

test('the preview path does not import the graph renderer', () => {
 ['./recurringReward.js', '../../../Util/payoutCurve.js'].forEach((path) => {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');

  assert.ok(!source.includes('payoutGraph'), `${path} imports payoutGraph`);
 });
});

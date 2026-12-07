/* eslint-disable @typescript-eslint/naming-convention */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PermissionFlagsBits } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import EconomyPlugin from '../Plugin.js';

const G = '1';

type Balance = { user: string; balance: number };
type BalanceWhere = { guild: string; balance: { gt: number } };

const stored: Balance[] = [
 { user: 'b', balance: 20 },
 { user: 'a', balance: 50 },
 { user: 'c', balance: 0 },
];

const makePlugin = (opts: { active?: boolean | null } = {}) => {
 const calls: Record<string, unknown[]> = {
  findSetting: [],
  findMany: [],
  findUnique: [],
  count: [],
  writes: [],
 };
 const record = (name: string) => async (args: unknown) => {
  calls.writes.push([name, args]);
  return {};
 };

 const economySetting = {
  findUnique: async (args: unknown) => {
   calls.findSetting.push(args);
   return opts.active === null ? null : { active: opts.active ?? true };
  },
  upsert: record('economySetting.upsert'),
  create: record('economySetting.create'),
  createMany: record('economySetting.createMany'),
 };
 const economyBalance = {
  findMany: async (args: { where: BalanceWhere; take: number }) => {
   calls.findMany.push(args);
   return stored
    .filter((row) => row.balance > args.where.balance.gt)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, args.take)
    .map((row) => ({ guild: G, ...row }));
  },
  findUnique: async (args: { where: { guild_user: { guild: string; user: string } } }) => {
   calls.findUnique.push(args.where);
   const row = stored.find((entry) => entry.user === args.where.guild_user.user);
   return row ? { guild: G, ...row } : null;
  },
  count: async (args: { where: BalanceWhere }) => {
   calls.count.push(args.where);
   return stored.filter((row) => row.balance > args.where.balance.gt).length;
  },
  create: record('economyBalance.create'),
  createMany: record('economyBalance.createMany'),
  upsert: record('economyBalance.upsert'),
  update: record('economyBalance.update'),
  updateMany: record('economyBalance.updateMany'),
 };
 const hydrator = {
  guildPerms: async (_guildId: string, userId: string) =>
   userId === 'member' ? 0n : PermissionFlagsBits.ManageGuild,
 };
 const t = { ...createTranslator(en), base: createTranslator(base) };
 const client = {
  cache: { on: () => undefined },
  db: { client: { economySetting, economyBalance } },
 };
 const plugin = Object.assign(new EconomyPlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G,
  getAPI: async () => ({ guilds: { util: { hydrator } } }),
  t: async () => t,
 }) as unknown as EconomyPlugin;

 return { plugin, calls };
};

test('lists the richest members like the Discord board, with the viewer rank', async () => {
 const { plugin, calls } = makePlugin();

 assert.deepEqual(await plugin.economyLeaderboard(G, 'b'), {
  top: [
   { userId: 'a', balance: 50 },
   { userId: 'b', balance: 20 },
  ],
  own: { rank: 2, balance: 20 },
 });
 assert.deepEqual(calls.findSetting, [{ where: { guild: G } }]);
 assert.deepEqual(calls.findMany, [
  { where: { guild: G, balance: { gt: 0 } }, orderBy: { balance: 'desc' }, take: 10 },
 ]);
 assert.deepEqual(calls.count, [{ guild: G, balance: { gt: 20 } }]);
 assert.deepEqual(calls.writes, []);
});

test('a viewer without a balance gets no rank and no balance row', async () => {
 const { plugin, calls } = makePlugin();

 assert.equal((await plugin.economyLeaderboard(G, 'nobody')).own, null);
 assert.deepEqual(calls.findUnique, [{ guild_user: { guild: G, user: 'nobody' } }]);
 assert.deepEqual(calls.count, []);
 assert.deepEqual(calls.writes, []);
});

test('peekRank reads without writing', async () => {
 const { plugin, calls } = makePlugin();

 assert.deepEqual(await plugin.bank.peekRank(G, 'a'), { rank: 1, balance: 50 });
 assert.equal(await plugin.bank.peekRank(G, 'nobody'), null);
 assert.deepEqual(calls.writes, []);
});

test('refuses while the economy is off or has no settings', async () => {
 const off = refusal(409, 'Economy is off', 'The currency system is not active here.');

 for (const active of [false, null]) {
  const { plugin, calls } = makePlugin({ active });

  await assert.rejects(plugin.economyLeaderboard(G, 'a'), off);
  assert.deepEqual(calls.findMany, []);
  assert.deepEqual(calls.writes, []);
 }
});

test('refuses without Manage Server before any read', async () => {
 const { plugin, calls } = makePlugin();

 await assert.rejects(
  plugin.economyLeaderboard(G, 'member'),
  refusal(403, 'Missing Manage Server', 'You need the Manage Server permission.'),
 );
 assert.deepEqual(calls.findSetting, []);
 assert.deepEqual(calls.findMany, []);
});

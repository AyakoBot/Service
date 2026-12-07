import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TierBasis } from '@ayako/database';
import { PermissionFlagsBits } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import { leaderboardLimit } from '../constants.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import BoostersPlugin from '../Plugin.js';

import { boardOf } from './board.js';
import { dayMs, rankBoosters, type BoardRow } from './boostDays.js';

const OTHER_G = '1';
const NOW = Date.now();
const GRACE = 3;

const userOf = (index: number) => `u${String(index).padStart(2, '0')}`;

const rows: BoardRow[] = [
 ...Array.from({ length: 40 }, (_, index) => ({
  user: userOf(index),
  start: NOW - (100 + index) * dayMs,
  end: NOW - 50 * dayMs,
 })),
 { user: 'runner', start: NOW - 10 * dayMs, end: null },
];

const makePlugin = () => {
 const calls = {
  findMany: [] as unknown[],
  findUnique: [] as unknown[],
  guildPerms: [] as string[],
 };

 const boostTracker = {
  findMany: async (args: unknown) => {
   calls.findMany.push(args);
   return rows;
  },
 };
 const boosterRoleSettings = {
  findUnique: async (args: unknown) => {
   calls.findUnique.push(args);
   return { runGrace: GRACE };
  },
 };
 const hydrator = {
  guildPerms: async (_guildId: string, userId: string) => {
   calls.guildPerms.push(userId);
   return userId === 'member' ? 0n : PermissionFlagsBits.ManageGuild;
  },
 };
 const t = { ...createTranslator(en), base: createTranslator(base) };
 const client = {
  cache: { on: () => undefined },
  db: { client: { boostTracker, boosterRoleSettings } },
 };
 const plugin = Object.assign(new BoostersPlugin(client as never), {
  client,
  getAPI: async () => ({ guilds: { util: { hydrator } } }),
  t: async () => t,
 }) as unknown as BoostersPlugin;

 return { plugin, calls, guildId: plugin.pilotGuilds[0] };
};

test('ranks the total board like rankBoosters and cuts it at the limit', async () => {
 const { plugin, calls, guildId } = makePlugin();
 const board = await boardOf.call(plugin, guildId, TierBasis.total, userOf(5));
 const expected = rankBoosters(rows, Date.now(), TierBasis.total, GRACE);

 assert.equal(board.top.length, leaderboardLimit);
 assert.deepEqual(board.top, expected.slice(0, leaderboardLimit));
 assert.deepEqual(board.own, { position: 35, days: 55 });
 assert.deepEqual(calls.findMany, [{ where: { guild: guildId } }]);
 assert.deepEqual(calls.findUnique, [{ where: { id: guildId } }]);
});

test('gives no position to a member who never boosted', async () => {
 const { plugin, guildId } = makePlugin();

 assert.equal((await boardOf.call(plugin, guildId, TierBasis.total, 'nobody')).own, null);
});

test('the run board keeps only members with a current run', async () => {
 const { plugin, guildId } = makePlugin();
 const board = await boardOf.call(plugin, guildId, TierBasis.run, userOf(5));

 assert.deepEqual(board.top, [{ userId: 'runner', days: 10, since: NOW - 10 * dayMs }]);
 assert.equal(board.own, null);
 assert.deepEqual((await boardOf.call(plugin, guildId, TierBasis.run, 'runner')).own, {
  position: 1,
  days: 10,
 });
});

test('the plugin method returns the board with its basis', async () => {
 const { plugin, guildId } = makePlugin();

 assert.deepEqual(await plugin.boostLeaderboard(guildId, 'runner', TierBasis.run), {
  basis: TierBasis.run,
  ...(await boardOf.call(plugin, guildId, TierBasis.run, 'runner')),
 });
});

test('refuses an unknown basis before any read', async () => {
 const { plugin, calls, guildId } = makePlugin();

 await assert.rejects(
  plugin.boostLeaderboard(guildId, 'manager', 'weekly' as TierBasis),
  refusal(400, 'Invalid request'),
 );
 assert.deepEqual(calls.guildPerms, []);
 assert.deepEqual(calls.findMany, []);
});

test('refuses a server outside the pilot', async () => {
 const { plugin, calls } = makePlugin();

 await assert.rejects(
  plugin.boostLeaderboard(OTHER_G, 'manager', TierBasis.total),
  refusal(404, 'Unknown setting', 'This feature is not available on this server.'),
 );
 assert.deepEqual(calls.findMany, []);
});

test('refuses without Manage Server before reading the board', async () => {
 const { plugin, calls, guildId } = makePlugin();

 await assert.rejects(
  plugin.boostLeaderboard(guildId, 'member', TierBasis.total),
  refusal(403, 'Missing Manage Server', 'You need the Manage Server permission.'),
 );
 assert.deepEqual(calls.findMany, []);
});

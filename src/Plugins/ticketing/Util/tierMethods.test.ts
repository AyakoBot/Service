import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Prisma, TicketPlacementMode, TicketState, TicketType } from '@ayako/database';
import { ChannelType, PermissionFlagsBits } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import { MoveDirection, TierOp } from '../Classes/Enums.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import TicketPlugin from '../Plugin.js';

import * as tierMethods from './tierMethods.js';

const G = '1';
const OTHER_G = '2';
const SYSTEM = '100';
const FOREIGN_SYSTEM = '200';

type StubTier = {
 id: Prisma.Decimal;
 settingsId: string;
 name: string;
 rank: number;
 claimRoles: string[];
 category: string | null;
 channel: string | null;
 reminderSeconds: Prisma.Decimal;
};

const tier = (id: string, name: string, rank: number): StubTier => ({
 id: new Prisma.Decimal(id),
 settingsId: SYSTEM,
 name,
 rank,
 claimRoles: ['r1'],
 category: 'cat',
 channel: null,
 reminderSeconds: new Prisma.Decimal(rank * 60),
});

const makePlugin = (opts: { forum?: boolean; failDelete?: boolean } = {}) => {
 let tiers = [tier('11', 'First', 0), tier('12', 'Second', 1)];
 const reads: string[] = [];
 const writes: unknown[] = [];
 const counts: unknown[] = [];
 const errors: string[] = [];

 const settings = {
  id: SYSTEM,
  guild: G,
  type: TicketType.Channel,
  placementMode: opts.forum
   ? TicketPlacementMode.UnifiedForum
   : TicketPlacementMode.SeparateSpaces,
  createTags: Array.from({ length: 18 }, (_, i) => `tag ${i}`),
  claimTags: [],
  closeTags: [],
 };

 const byId = (id: string) => tiers.find((entry) => String(entry.id) === id);
 const db = {
  findMany: async (_table: string, args: { where: { settingsId: string } }) => {
   reads.push(args.where.settingsId);
   return tiers.map((entry) => ({ ...entry })).sort((a, b) => a.rank - b.rank);
  },
  client: {
   ticketSetting: {
    findFirst: async ({ where }: { where: { id: string; guild: string } }) =>
     where.id === SYSTEM && where.guild === G ? settings : null,
   },
   ticketTier: {
    create: async (args: { data: { id: string; name: string; rank: number } }) => {
     writes.push(['create', args.data.name, args.data.rank]);
     const created = { ...tier(args.data.id, args.data.name, args.data.rank) };
     tiers.push(created);
     return created;
    },
    update: async (args: { where: { id: string }; data: Partial<StubTier> }) => {
     writes.push(['update', args.where.id, args.data]);
     return Object.assign(byId(args.where.id) as StubTier, args.data);
    },
    delete: async (args: { where: { id: string } }) => {
     if (opts.failDelete) throw new Error('db down');
     writes.push(['delete', args.where.id]);
     tiers = tiers.filter((entry) => String(entry.id) !== args.where.id);
    },
   },
   ticket: {
    count: async (args: unknown) => {
     counts.push(args);
     return 3;
    },
   },
  },
 };

 const cache = {
  on: () => undefined,
  roles: { getAll: async (id: string) => (id === G ? [{ id: G }, { id: 'r1' }] : []) },
  channels: {
   get: async (id: string) =>
    id === 'cat' || id === 'cat2' ? { id, guild_id: G, type: ChannelType.GuildCategory } : null,
  },
 };
 const hydrator = {
  guildPerms: async (_guildId: string, userId: string) =>
   userId === 'manager' ? PermissionFlagsBits.ManageGuild : 0n,
 };
 const t = { ...createTranslator(en), base: createTranslator(base) };
 const client = { cache, db };
 const plugin = Object.assign(new TicketPlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G,
  getAPI: async () => ({ guilds: { util: { hydrator } } }),
  t: async () => t,
  nonFatalError: (_error: unknown, context: string) => {
   errors.push(context);
  },
 }) as unknown as TicketPlugin;

 return { plugin, reads, writes, counts, errors, names: () => tiers.map((entry) => entry.name) };
};

const input = (name: string) => ({
 name,
 claimRoles: ['r1'],
 category: 'cat2',
 channel: null,
 reminderSeconds: 120,
});

const unknownRow = refusal(404, 'Unknown row', 'That entry was not found on this server.');

test('lists the tiers of the system in rank order', async () => {
 const { plugin, reads } = makePlugin();

 assert.deepEqual(await plugin.listTiers(G, 'manager', SYSTEM), [
  {
   id: '11',
   name: 'First',
   rank: 0,
   claimRoles: ['r1'],
   category: 'cat',
   channel: null,
   reminderSeconds: 0,
  },
  {
   id: '12',
   name: 'Second',
   rank: 1,
   claimRoles: ['r1'],
   category: 'cat',
   channel: null,
   reminderSeconds: 60,
  },
 ]);
 assert.deepEqual(reads, [SYSTEM]);
 assert.deepEqual(
  await plugin.listTiers(G, 'manager', SYSTEM),
  await tierMethods.listTiers.call(plugin, G, 'manager', SYSTEM),
 );
});

test('refuses a system of another server before reading its tiers', async () => {
 const { plugin, reads, writes } = makePlugin();
 const remove = { op: TierOp.Delete as const, tierId: '11' };

 await assert.rejects(plugin.listTiers(G, 'manager', FOREIGN_SYSTEM), unknownRow);
 await assert.rejects(plugin.checkTierChange(G, 'manager', FOREIGN_SYSTEM, remove), unknownRow);
 await assert.rejects(plugin.applyTierChange(G, 'manager', FOREIGN_SYSTEM, remove), unknownRow);
 await assert.rejects(
  plugin.listTiers(OTHER_G, 'manager', SYSTEM),
  refusal(404, 'Unknown setting', 'This feature is not available on this server.'),
 );
 assert.deepEqual(reads, []);
 assert.deepEqual(writes, []);
});

test('refuses without Manage Server before any read', async () => {
 const { plugin, reads } = makePlugin();
 const denied = refusal(403, 'Missing Manage Server', 'You need the Manage Server permission.');

 await assert.rejects(plugin.listTiers(G, 'viewer', SYSTEM), denied);
 await assert.rejects(
  plugin.applyTierChange(G, 'viewer', SYSTEM, { op: TierOp.Delete, tierId: '11' }),
  denied,
 );
 assert.deepEqual(reads, []);
});

test('refuses a tier outside the system', async () => {
 const { plugin, writes } = makePlugin();

 await assert.rejects(
  plugin.checkTierChange(G, 'manager', SYSTEM, { op: TierOp.Delete, tierId: '99' }),
  unknownRow,
 );
 await assert.rejects(
  plugin.applyTierChange(G, 'manager', SYSTEM, {
   op: TierOp.Move,
   tierId: '99',
   direction: MoveDirection.Up,
  }),
  unknownRow,
 );
 await assert.rejects(
  plugin.applyTierChange(G, 'manager', SYSTEM, {
   op: TierOp.Save,
   tierId: '99',
   input: input('X'),
  }),
  unknownRow,
 );
 assert.deepEqual(writes, []);
});

test('rejects a malformed change', async () => {
 const { plugin, reads } = makePlugin();
 const invalid = refusal(400, 'Invalid request');
 const bad = [
  { op: 'rename', tierId: '11' },
  { op: TierOp.Delete, tierId: 'abc' },
  { op: TierOp.Move, tierId: '11', direction: 'left' },
  { op: TierOp.Save, tierId: null, input: { name: 1, claimRoles: [] } },
  { op: TierOp.Save, tierId: null, input: { name: 'x', claimRoles: [1] } },
  null,
 ];

 for (const change of bad) {
  await assert.rejects(plugin.checkTierChange(G, 'manager', SYSTEM, change as never), invalid);
 }
 await assert.rejects(plugin.listTiers(G, 'manager', '1e3'), invalid);
 assert.deepEqual(reads, []);
});

test('adds a tier at the end', async () => {
 const { plugin, writes, names } = makePlugin();
 const change = { op: TierOp.Save as const, tierId: null, input: input('  Third ') };

 assert.deepEqual(await plugin.checkTierChange(G, 'manager', SYSTEM, change), {
  title: 'Add escalation tier',
  rows: [
   { label: 'Name', value: 'Third' },
   { label: 'Claim roles', value: 'r1' },
   { label: 'Ticket category', value: 'cat2' },
   { label: 'Unclaimed reminder', value: '2m' },
  ],
  consequences: ['A new tier is added at position 3.'],
  channels: ['cat2'],
 });
 assert.deepEqual(writes, []);

 const { tiers } = await plugin.applyTierChange(G, 'manager', SYSTEM, change);
 assert.deepEqual(writes, [['create', 'Third', 2]]);
 assert.deepEqual(
  tiers.map((entry) => entry.name),
  ['First', 'Second', 'Third'],
 );
 assert.deepEqual(names(), ['First', 'Second', 'Third']);
});

test('edits a tier and shows what changes', async () => {
 const { plugin, writes } = makePlugin();
 const change = { op: TierOp.Save as const, tierId: '12', input: input('Second') };

 const card = await plugin.checkTierChange(G, 'manager', SYSTEM, change);
 assert.equal(card.title, 'Edit escalation tier');
 assert.deepEqual(card.rows, [
  { label: 'Name', value: 'Second' },
  { label: 'Claim roles', value: 'r1' },
  { label: 'Ticket category', value: 'cat → cat2' },
  { label: 'Unclaimed reminder', value: '1m → 2m' },
 ]);
 assert.deepEqual(card.consequences, ['The tier is updated.']);
 assert.deepEqual(writes, []);

 await plugin.applyTierChange(G, 'manager', SYSTEM, change);
 assert.deepEqual(writes, [
  [
   'update',
   '12',
   { name: 'Second', claimRoles: ['r1'], category: 'cat2', channel: null, reminderSeconds: 120 },
  ],
 ]);
});

test('refuses an invalid input with the editor text', async () => {
 const { plugin, writes } = makePlugin();
 const change = { op: TierOp.Save as const, tierId: null, input: input('  ') };
 const nameRequired = refusal(422, 'Invalid tier', 'A tier name is required.');

 await assert.rejects(plugin.checkTierChange(G, 'manager', SYSTEM, change), nameRequired);
 await assert.rejects(plugin.applyTierChange(G, 'manager', SYSTEM, change), nameRequired);
 assert.deepEqual(writes, []);
});

test('refuses a name over the forum tag budget', async () => {
 const { plugin, writes } = makePlugin({ forum: true });
 const change = { op: TierOp.Save as const, tierId: null, input: input('Third') };
 const budget = refusal(422, 'Invalid tier', en.tierEditor.errors.forumTagBudget);

 await assert.rejects(plugin.checkTierChange(G, 'manager', SYSTEM, change), budget);
 await assert.rejects(plugin.applyTierChange(G, 'manager', SYSTEM, change), budget);
 assert.deepEqual(writes, []);
});

test('deleting names the tier and counts its open tickets', async () => {
 const { plugin, writes, counts } = makePlugin();
 const change = { op: TierOp.Delete as const, tierId: '11' };

 assert.deepEqual(await plugin.checkTierChange(G, 'manager', SYSTEM, change), {
  title: 'Delete escalation tier',
  rows: [
   { label: 'Name', value: 'First' },
   { label: 'Open tickets at this tier', value: '3' },
  ],
  consequences: ['Tickets at this tier lose their tier.'],
  channels: [],
 });
 assert.deepEqual(counts, [
  {
   where: { tierId: '11', state: { in: [TicketState.opened, TicketState.claimed] } },
  },
 ]);
 assert.deepEqual(writes, []);

 const { tiers } = await plugin.applyTierChange(G, 'manager', SYSTEM, change);
 assert.deepEqual(
  tiers.map((entry) => [entry.name, entry.rank]),
  [['Second', 0]],
 );
});

test('a move at the edge changes nothing', async () => {
 const { plugin, writes } = makePlugin();
 const change = { op: TierOp.Move as const, tierId: '11', direction: MoveDirection.Up };

 const card = await plugin.checkTierChange(G, 'manager', SYSTEM, change);
 assert.deepEqual(card.rows, [
  { label: 'Name', value: 'First' },
  { label: 'Position', value: '1' },
 ]);
 assert.deepEqual(card.consequences, ['The order stays the same.']);

 const { tiers } = await plugin.applyTierChange(G, 'manager', SYSTEM, change);
 assert.deepEqual(
  tiers.map((entry) => entry.name),
  ['First', 'Second'],
 );
 assert.deepEqual(writes, []);
});

test('moves a tier down', async () => {
 const { plugin, writes } = makePlugin();
 const change = { op: TierOp.Move as const, tierId: '11', direction: MoveDirection.Down };

 const card = await plugin.checkTierChange(G, 'manager', SYSTEM, change);
 assert.deepEqual(card.title, 'Move escalation tier');
 assert.deepEqual(card.rows[1], { label: 'Position', value: '1 → 2' });
 assert.deepEqual(card.consequences, ['The tier moves to position 2.']);
 assert.deepEqual(writes, []);

 const { tiers } = await plugin.applyTierChange(G, 'manager', SYSTEM, change);
 assert.deepEqual(
  tiers.map((entry) => entry.name),
  ['Second', 'First'],
 );
});

test('a failed write is logged and asks to try again', async () => {
 const { plugin, errors } = makePlugin({ failDelete: true });

 await assert.rejects(
  plugin.applyTierChange(G, 'manager', SYSTEM, { op: TierOp.Delete, tierId: '11' }),
  refusal(422, 'Try again', 'This could not be checked. Try again later.'),
 );
 assert.deepEqual(errors, ['tierChange']);
});

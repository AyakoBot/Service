import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Prisma } from '@ayako/database';

import { deleteSavedDesign, designDeleteGuard, designUsers } from './designUsage.js';
import { SavedDesignKind } from './savedRef.js';

type Row = Record<string, unknown>;

const matches = (row: Row, where: Row): boolean =>
 Object.entries(where).every(([key, value]) => {
  if (key === 'OR') return (value as Row[]).some((branch) => matches(row, branch));
  if (value === null) return row[key] === null || row[key] === undefined;
  return row[key] !== null && row[key] !== undefined && String(row[key]) === String(value);
 });

const designField = (column: string, table: string, embed: string, components: string) => ({
 column,
 savedDesign: { table, embed, components },
});

const schema = (table: string, fields: unknown[]) => ({
 table,
 groups: [{ id: 'main', fields: [{ column: 'name' }, ...fields] }],
});

const makeFake = (extraOf = (def: object): object => def) => {
 const tables: Record<string, Row[]> = {
  welcomeSetting: [
   {
    id: 'w1',
    guild: 'g1',
    welcomeComponents: 'Big',
    welcomeComponentsId: new Prisma.Decimal(7),
    goodbyeComponents: 'Big',
    goodbyeComponentsId: new Prisma.Decimal(7),
   },
   {
    id: 'w2',
    guild: 'g1',
    welcomeComponents: 'Big',
    welcomeComponentsId: new Prisma.Decimal(8),
   },
   { id: 'w3', guild: 'g2', welcomeComponentsId: new Prisma.Decimal(7) },
  ],
  confessionSetting: [
   { id: 'c1', guild: 'g1', components: 'Big', componentsId: null },
   { id: 'c2', guild: 'g1', embed: 'Big', embedId: null },
   { id: 'c3', guild: 'g1', components: '', componentsId: null },
  ],
  giveawayTemplate: [{ id: 't1', guild: 'g1', componentsId: new Prisma.Decimal(7) }],
 };

 const delegate = (table: string) => ({
  findMany: async ({ where }: { where: Row }) => tables[table].filter((row) => matches(row, where)),
 });

 const confessions = schema('confessionSetting', [
  designField('design', 'confessionSetting', 'embed', 'components'),
 ]);

 const plugins = [
  {
   name: 'Welcome',
   settingName: 'welcome',
   settingsSchema: schema('welcomeSetting', [
    designField('welcomeDesign', 'welcomeSetting', 'welcomeEmbed', 'welcomeComponents'),
    designField('goodbyeDesign', 'welcomeSetting', 'goodbyeEmbed', 'goodbyeComponents'),
   ]),
  },
  {
   name: 'Confessions',
   settingName: 'confessions',
   isLiveFor: () => false,
   isEnabled: () => false,
   settingsSchema: confessions,
   extraSchemas: { 'confessions-copy': extraOf(confessions) },
  },
  {
   name: 'Giveaways',
   settingName: 'giveaways',
   extraSchemas: {
    'giveaway-templates': schema('giveawayTemplate', [
     designField('design', 'giveawayTemplate', 'embed', 'components'),
    ]),
   },
  },
 ];

 return {
  plugins,
  db: {
   client: Object.fromEntries(Object.keys(tables).map((table) => [table, delegate(table)])),
  },
 } as never;
};

const big = { id: new Prisma.Decimal(7), name: 'Big' };

test('designUsers finds rows by id, and by name only where no id is stored', async () => {
 const users = await designUsers.call(makeFake(), 'g1', SavedDesignKind.Components, big);

 assert.deepEqual(users, [
  { setting: 'welcome', rowId: 'w1', field: 'welcomeDesign' },
  { setting: 'welcome', rowId: 'w1', field: 'goodbyeDesign' },
  { setting: 'confessions', rowId: 'c1', field: 'design' },
  { setting: 'giveaway-templates', rowId: 't1', field: 'design' },
 ]);
});

test('designUsers reports a field shared by a copied extra schema once', async () => {
 const users = await designUsers.call(
  makeFake((def) => ({ ...def })),
  'g1',
  SavedDesignKind.Components,
  big,
 );

 assert.deepEqual(users, [
  { setting: 'welcome', rowId: 'w1', field: 'welcomeDesign' },
  { setting: 'welcome', rowId: 'w1', field: 'goodbyeDesign' },
  { setting: 'confessions', rowId: 'c1', field: 'design' },
  { setting: 'giveaway-templates', rowId: 't1', field: 'design' },
 ]);
});

test('designUsers reads the embed columns for an embed design', async () => {
 const users = await designUsers.call(makeFake(), 'g1', SavedDesignKind.Embed, big);
 assert.deepEqual(users, [{ setting: 'confessions', rowId: 'c2', field: 'design' }]);
});

test('designUsers never matches an empty name', async () => {
 const users = await designUsers.call(makeFake(), 'g1', SavedDesignKind.Components, {
  id: '99',
  name: '',
 });
 assert.deepEqual(users, []);
});

const ctx = (client: never) =>
 ({
  client,
  guildId: 'g1',
  plugin: {
   t: async () => ({
    base: { savedDesigns: { inUse: ({ list }: { list: string }) => `in use: ${list}` } },
   }),
  },
 }) as never;

test('designDeleteGuard refuses a design in use and names each plugin once', async () => {
 const fake = makeFake();
 const guard = designDeleteGuard(SavedDesignKind.Components);

 assert.deepEqual(await guard(big, ctx(fake)), {
  ok: false,
  reason: 'in use: Welcome, Confessions, Giveaways',
 });
 assert.deepEqual(await guard({ id: '99', name: 'Unused' }, ctx(fake)), { ok: true });
});

const deletingPlugin = (verdicts: { ok: boolean; reason?: string }[]) => {
 const errors: unknown[] = [];
 const plugin = {
  client: {},
  t: async () => ({ base: { errors: { unknownError: () => 'unknown' } } }),
  nonFatalError: (error: unknown) => {
   errors.push(error);
  },
  settingsSchema: { canDelete: async () => verdicts.shift() ?? { ok: true } },
 } as never;

 return { plugin, errors };
};

const foreignKey = () =>
 new Prisma.PrismaClientKnownRequestError('fk', { code: 'P2003', clientVersion: 'test' });

test('deleteSavedDesign removes an unused design and refuses one in use', async () => {
 const removed: string[] = [];
 const remove = async () => {
  removed.push('7');
 };

 const unused = deletingPlugin([{ ok: true }]);
 assert.equal(await deleteSavedDesign.call(unused.plugin, 'g1', big, remove), null);
 assert.deepEqual(removed, ['7']);

 const used = deletingPlugin([{ ok: false, reason: 'in use: Welcome' }]);
 assert.equal(await deleteSavedDesign.call(used.plugin, 'g1', big, remove), 'in use: Welcome');
 assert.deepEqual(removed, ['7']);
});

test('deleteSavedDesign answers a pick made during the delete with the in-use sentence', async () => {
 const { plugin, errors } = deletingPlugin([{ ok: true }, { ok: false, reason: 'in use: RP' }]);
 const remove = async () => {
  throw foreignKey();
 };

 assert.equal(await deleteSavedDesign.call(plugin, 'g1', big, remove), 'in use: RP');
 assert.equal(errors.length, 1);
});

test('deleteSavedDesign shows any other failure as its message', async () => {
 const { plugin, errors } = deletingPlugin([{ ok: true }]);
 const remove = async () => {
  throw new Error('db down');
 };

 assert.equal(await deleteSavedDesign.call(plugin, 'g1', big, remove), 'db down');
 assert.equal(errors.length, 1);
});

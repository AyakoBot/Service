import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Prisma } from '@ayako/database';
import { ChannelType } from '@discordjs/core';

import { EditorType } from '../EditorType.js';
import type { SettingsSchemaDef } from '../SettingsSchema.js';

import {
 check as checkSetting,
 create as createSetting,
 describe as describeSetting,
 list as listSettings,
 remove as removeSetting,
 replyTo,
 set as setSetting,
 startSettingsBridge,
} from './bridge.js';
import { BridgeError } from './bridgeGuard.js';

const makeFake = (
 opts: {
  multiRow?: boolean;
  rows?: Record<string, unknown>[];
  canDelete?: () => Promise<{ ok: boolean; reason?: string }>;
  failDesignRead?: boolean;
 } = {},
) => {
 const calls = {
  updates: [] as unknown[],
  creates: [] as Record<string, unknown>[],
  deletes: [] as unknown[],
  onChange: 0,
  sideWrites: 0,
  designSelects: [] as Record<string, unknown>[],
 };
 const rows = opts.rows ?? [
  { id: 'g1', guild: 'g1', token: 'super-secret', count: 5n, on: false, max: 10 },
 ];

 const schema = {
  table: 'demoSetting',
  rowKey: 'id',
  multiRow: opts.multiRow ?? false,
  rowLabel: (_t: unknown, row: Record<string, unknown>) => String(row.id),
  onChange: async () => {
   calls.onChange += 1;
  },
  canDelete: opts.canDelete,
  groups: [
   {
    id: 'main',
    label: () => 'Main',
    fields: [
     { column: 'token', editor: EditorType.String, label: () => 'Token', secret: true },
     { column: 'on', editor: EditorType.Boolean, label: () => 'On' },
     {
      column: 'count',
      editor: EditorType.Number,
      label: () => 'Count',
      validate: (value: unknown) => ({ ok: Number(value) >= 0, reason: 'Must not be negative' }),
     },
     {
      column: 'extra',
      editor: EditorType.Number,
      label: () => 'Extra',
      showIf: (row: Record<string, unknown>) => ({
       ok: row.on === true,
       reason: 'Turn it on first',
      }),
     },
     { column: 'max', editor: EditorType.Number, label: () => 'Max' },
     { column: 'logChannel', editor: EditorType.Channel, label: () => 'Log channel' },
     { column: 'active', editor: EditorType.Boolean, label: () => 'Active', headerToggle: true },
     { column: 'needed', editor: EditorType.String, label: () => 'Needed', required: true },
     {
      column: 'min',
      editor: EditorType.Number,
      label: () => 'Min',
      validate: (value: unknown, row: Record<string, unknown>) => ({
       ok: Number(value) <= Number(row.max),
       reason: 'Min above max',
      }),
     },
     {
      column: 'picked',
      editor: EditorType.String,
      label: () => 'Picked',
      // Stands in for transforms that touch other columns, such as savedRefTransform.
      transform: async (value: unknown, ctx: { dryRun?: boolean }) => {
       if (!ctx.dryRun) calls.sideWrites += 1;
       return { value };
      },
     },
     {
      column: 'link',
      editor: EditorType.SettingLink,
      label: () => 'Link',
      options: [{ value: 'r1', label: () => 'Reward r1' }],
      // Stands in for createCrossAdvert: advert prose instead of the value when the partner is missing.
      virtual: {
       prose: true,
       read: async (row: Record<string, unknown>) =>
        row.partnerMissing ? 'Add the partner bot: https://invite.example' : (row.linked ?? null),
       write: async () => ({ ok: true }),
      },
     },
     {
      column: 'design',
      editor: EditorType.SavedDesign,
      label: () => 'Design',
      savedDesign: {
       table: 'welcomeSetting',
       embed: 'designEmbed',
       components: 'designComponents',
      },
      options: async () =>
       Array.from({ length: 24 }, (_, i) => ({ value: `c:${100 + i}`, label: `Design ${i}` })),
      virtual: {
       read: async (row: Record<string, unknown>) => row.design ?? null,
       write: async (value: unknown) => {
        calls.updates.push({ design: value });
        return { ok: true };
       },
      },
     },
    ],
   },
   {
    id: 'locked',
    label: () => 'Locked',
    availableIf: async () => ({ ok: false, reason: 'Needs Economy' }),
    fields: [{ column: 'reward', editor: EditorType.Number, label: () => 'Reward' }],
   },
  ],
 } as unknown as SettingsSchemaDef;

 const plugin = {
  name: 'Demo',
  isLiveFor: (guildId: string) => guildId === 'g1',
  t: async () => ({}),
  nonFatalError: () => undefined,
 };

 const delegate = {
  findFirst: async ({ where }: { where: Record<string, unknown> }) =>
   rows.find((r) => r.guild === where.guild && (!where.id || r.id === where.id)) ?? null,
  findMany: async () => [...rows],
  create: async ({ data }: { data: Record<string, unknown> }) => {
   calls.creates.push(data);
   return data;
  },
  updateMany: async (args: { data: Record<string, unknown> }) => {
   if (args.data.max === 99) {
    throw new Prisma.PrismaClientValidationError('bad', { clientVersion: 'test' });
   }
   calls.updates.push(args);
  },
  deleteMany: async (args: unknown) => {
   calls.deletes.push(args);
  },
 };

 const channels: Record<string, { guild_id: string; type: ChannelType }> = {
  own: { guild_id: 'g1', type: ChannelType.GuildText },
  foreign: { guild_id: 'g2', type: ChannelType.GuildText },
 };

 const fake = {
  client: {
   cache: {
    channels: { get: async (id: string) => channels[id] ?? null },
    threads: { get: async () => null },
   },
   db: {
    client: {
     customEmbed: { findFirst: async () => null },
     customComponents: {
      findFirst: async (args: {
       where: Record<string, unknown>;
       select: Record<string, unknown>;
      }) => {
       calls.designSelects.push(args.select);
       if (opts.failDesignRead) throw new Error('design read failed');
       return args.where.guild === 'g1' && args.where.id === '7'
        ? { id: '7', name: 'Big', components: [] }
        : null;
      },
     },
    },
   },
  },
  resolveSchema: () => ({ plugin, schema }),
  tableClient: () => delegate,
 } as never;

 return { fake, calls };
};

const save = (fake: never, column: string, value: unknown) =>
 setSetting.call(fake, {
  guildId: 'g1',
  userId: 'u1',
  setting: 'demo',
  rowId: 'g1',
  column,
  value,
 });

test('describe keeps secrets in Service, makes bigints JSON-safe and reports hidden fields', async () => {
 const { fake } = makeFake();
 const out = await describeSetting.call(fake, 'g1', 'demo');
 const row = out.rows[0];

 assert.equal(row.values.token, true);
 assert.equal(JSON.stringify(out).includes('super-secret'), false);
 assert.equal(row.values.count, '5');
 assert.equal(row.hidden.extra, 'Turn it on first');
 assert.equal(row.hiddenGroups.locked, 'Needs Economy');
});

test('describe never sends advert prose from a virtual field, only a real option value', async () => {
 const { fake } = makeFake({
  multiRow: true,
  rows: [
   { id: 'a', guild: 'g1', partnerMissing: true },
   { id: 'b', guild: 'g1', linked: 'r1' },
  ],
 });
 const out = await describeSetting.call(fake, 'g1', 'demo');

 assert.equal(out.rows[0].values.link, null);
 assert.equal(JSON.stringify(out).includes('invite.example'), false);
 assert.equal(out.rows[1].values.link, 'r1');
});

test('describe refuses a plugin that is not live for the guild', async () => {
 const { fake } = makeFake();
 await assert.rejects(describeSetting.call(fake, 'g2', 'demo'), /Unknown setting/);
});

test('describe returns multi-row entries in a stable order', async () => {
 const { fake } = makeFake({
  multiRow: true,
  rows: [
   { id: 'b', guild: 'g1' },
   { id: 'a', guild: 'g1' },
  ],
 });
 const out = await describeSetting.call(fake, 'g1', 'demo');
 assert.deepEqual(
  out.rows.map((r) => r.id),
  ['a', 'b'],
 );
});

test('set refuses invalid values, secrets, hidden fields and unavailable groups', async () => {
 const { fake, calls } = makeFake();

 await assert.rejects(save(fake, 'count', -1), (e: { status: number }) => e.status === 422);
 await assert.rejects(save(fake, 'token', 'x'), (e: { status: number }) => e.status === 403);
 await assert.rejects(save(fake, 'extra', 1), (e: { status: number }) => e.status === 409);
 await assert.rejects(save(fake, 'reward', 1), (e: { status: number }) => e.status === 409);
 assert.equal(calls.updates.length, 0);
 assert.equal(calls.onChange, 0);
});

test('set writes once and runs onChange once', async () => {
 const { fake, calls } = makeFake();

 await save(fake, 'count', 7);
 assert.equal(calls.updates.length, 1);
 assert.equal(calls.onChange, 1);
});

const dryRun = (
 fake: never,
 changes: { column: string; value: unknown }[],
 rowId: string | null = 'g1',
) => checkSetting.call(fake, { guildId: 'g1', userId: 'u1', setting: 'demo', rowId, changes });

test('check returns label, old and new value without writing', async () => {
 const { fake, calls } = makeFake();

 const out = await dryRun(fake, [{ column: 'count', value: 7 }]);
 assert.deepEqual(out.changes[0], {
  column: 'count',
  label: 'Count',
  editor: EditorType.Number,
  from: '5',
  to: '7',
 });
 assert.equal(calls.updates.length, 0);
 assert.equal(calls.onChange, 0);
});

test('check applies earlier changes before judging later ones', async () => {
 const { fake } = makeFake();

 await dryRun(fake, [
  { column: 'on', value: true },
  { column: 'extra', value: 1 },
 ]);
 await assert.rejects(
  dryRun(fake, [{ column: 'extra', value: 1 }]),
  (e: { status: number }) => e.status === 409,
 );
});

test('check refuses secrets and invalid values like set', async () => {
 const { fake } = makeFake();

 await assert.rejects(
  dryRun(fake, [{ column: 'token', value: 'x' }]),
  (e: { status: number }) => e.status === 403,
 );
 await assert.rejects(
  dryRun(fake, [{ column: 'count', value: -1 }]),
  (e: { status: number }) => e.status === 422,
 );
});

test('check with rowId null needs a multi-row plugin', async () => {
 await assert.rejects(
  dryRun(makeFake().fake, [{ column: 'count', value: 1 }], null),
  (e: { status: number }) => e.status === 400,
 );

 const out = await dryRun(makeFake({ multiRow: true }).fake, [{ column: 'count', value: 1 }], null);
 assert.equal(out.rowLabel, null);
});

test('create makes a multi-row entry', async () => {
 const { fake, calls } = makeFake({ multiRow: true });

 const out = await createSetting.call(fake, 'g1', 'demo');
 assert.match(out.rowId, /^\d+$/);
 assert.equal(calls.creates[0].guild, 'g1');

 await assert.rejects(
  createSetting.call(makeFake().fake, 'g1', 'demo'),
  (e: { status: number }) => e.status === 400,
 );
});

test('set ignores stray stored and overlay keys on the request', async () => {
 const { fake, calls } = makeFake();
 const request = (extra: Record<string, unknown>) =>
  setSetting.call(fake, {
   guildId: 'g1',
   userId: 'u1',
   setting: 'demo',
   rowId: 'g1',
   column: 'extra',
   value: 1,
   ...extra,
  } as never);

 await assert.rejects(
  request({ overlay: { on: true } }),
  (e: { status: number }) => e.status === 409,
 );
 await assert.rejects(
  request({ rowId: 'nope', column: 'count', stored: { id: 'nope', guild: 'g1' } }),
  (e: { status: number }) => e.status === 404,
 );
 assert.equal(calls.updates.length, 0);
});

test('check judges every change for the request guild', async () => {
 const { fake } = makeFake();

 const out = await dryRun(fake, [{ column: 'count', value: 7, guildId: 'g2' } as never]);
 assert.equal(out.changes[0].to, '7');
});

test('check runs transforms as a dry run, set lets them write', async () => {
 const { fake, calls } = makeFake();

 const out = await dryRun(fake, [{ column: 'picked', value: 'x' }]);
 assert.equal(out.changes[0].to, 'x');
 assert.equal(calls.sideWrites, 0);

 await save(fake, 'picked', 'x');
 assert.equal(calls.sideWrites, 1);
});

test('check validates against the row with earlier changes applied', async () => {
 const { fake } = makeFake();

 await dryRun(fake, [{ column: 'min', value: 5 }]);
 await assert.rejects(
  dryRun(fake, [
   { column: 'max', value: 3 },
   { column: 'min', value: 5 },
  ]),
  (e: { status: number }) => e.status === 422,
 );
 // set judges the stored row, where max is 10.
 await save(fake, 'min', 5);
});

test('set and check refuse a channel of another guild', async () => {
 const { fake, calls } = makeFake();

 await assert.rejects(
  save(fake, 'logChannel', 'foreign'),
  (e: { status: number }) => e.status === 422,
 );
 await assert.rejects(
  dryRun(fake, [{ column: 'logChannel', value: 'foreign' }]),
  (e: { status: number }) => e.status === 422,
 );
 assert.equal(calls.updates.length, 0);

 await save(fake, 'logChannel', 'own');
 assert.equal(calls.updates.length, 1);
});

test('set and check refuse an operator object as a value', async () => {
 const { fake, calls } = makeFake();

 await assert.rejects(
  save(fake, 'max', { increment: 1 }),
  (e: { status: number }) => e.status === 422,
 );
 assert.equal(calls.updates.length, 0);
});

test('switching a header toggle on needs its required fields, as in Discord', async () => {
 const { fake, calls } = makeFake();

 await assert.rejects(
  save(fake, 'active', true),
  (e: { status: number; message: string }) => e.status === 409 && e.message.includes('Needed'),
 );
 await assert.rejects(
  dryRun(fake, [{ column: 'active', value: true }]),
  (e: { status: number }) => e.status === 409,
 );
 await dryRun(fake, [
  { column: 'needed', value: 'x' },
  { column: 'active', value: true },
 ]);
 await save(fake, 'active', false);
 assert.equal(calls.updates.length, 1);
});

test('a value the database rejects is a 422, not a 500', async () => {
 const { fake } = makeFake();
 await assert.rejects(save(fake, 'max', 99), (e: { status: number }) => e.status === 422);
});

test('the listener does not start without SETTINGS_BRIDGE_ENV prod or dev', async () => {
 const previous = process.env.SETTINGS_BRIDGE_ENV;
 const fake = { logger: { log: () => undefined } } as never;

 delete process.env.SETTINGS_BRIDGE_ENV;
 assert.equal(await startSettingsBridge.call(fake), false);
 process.env.SETTINGS_BRIDGE_ENV = 'staging';
 assert.equal(await startSettingsBridge.call(fake), false);

 if (previous === undefined) delete process.env.SETTINGS_BRIDGE_ENV;
 else process.env.SETTINGS_BRIDGE_ENV = previous;
});

const remove = (fake: never, rowId: string) =>
 removeSetting.call(fake, { guildId: 'g1', setting: 'demo', rowId });

test('delete refuses single-row settings', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(remove(fake, 'g1'), (e: { status: number }) => e.status === 400);
 assert.equal(calls.deletes.length, 0);
});

test('delete honours the canDelete guard and passes its reason', async () => {
 const { fake, calls } = makeFake({
  multiRow: true,
  rows: [{ id: 'a', guild: 'g1' }],
  canDelete: async () => ({ ok: false, reason: 'Still in use' }),
 });
 await assert.rejects(
  remove(fake, 'a'),
  (e: { status: number; message: string }) => e.status === 409 && e.message === 'Still in use',
 );
 assert.equal(calls.deletes.length, 0);
 assert.equal(calls.onChange, 0);
});

test("delete removes only the guild's own row and runs onChange", async () => {
 const { fake, calls } = makeFake({
  multiRow: true,
  rows: [
   { id: 'a', guild: 'g1' },
   { id: 'b', guild: 'g2' },
  ],
 });

 await assert.rejects(remove(fake, 'b'), (e: { status: number }) => e.status === 404);
 assert.equal(calls.deletes.length, 0);

 await remove(fake, 'a');
 assert.deepEqual(calls.deletes, [{ where: { id: 'a', guild: 'g1' } }]);
 assert.equal(calls.onChange, 1);
});

test('a refusal carries the path of the handler error', async () => {
 const failing = (error: BridgeError) =>
  ({
   resolveSchema: () => {
    throw error;
   },
  }) as never;
 const raw = { id: 'r1', op: 'describe', guildId: 'g1', userId: 'u1', setting: 'demo' };

 assert.deepEqual(await replyTo.call(failing(new BridgeError(422, 'Bad', '0.2.1')), raw, 'r1'), {
  id: 'r1',
  ok: false,
  status: 422,
  error: 'Bad',
  path: '0.2.1',
 });
 assert.deepEqual(await replyTo.call(failing(new BridgeError(404, 'Gone')), raw, 'r1'), {
  id: 'r1',
  ok: false,
  status: 404,
  error: 'Gone',
 });
});

test('design.usedBy is dispatched to the design handler', async () => {
 const builder = { settingName: 'component-builder', isLiveFor: () => true };
 const welcome = {
  name: 'Welcome',
  settingName: 'welcome',
  settingsSchema: {
   groups: [
    {
     fields: [
      {
       column: 'welcomeDesign',
       savedDesign: {
        table: 'welcomeSetting',
        embed: 'welcomeEmbed',
        components: 'welcomeComponents',
       },
      },
     ],
    },
   ],
  },
 };
 const fake = {
  client: {
   plugins: [builder, welcome],
   db: {
    client: {
     customComponents: {
      findUnique: async () => ({ id: new Prisma.Decimal(7), guild: 'g1', name: 'Big' }),
     },
     welcomeSetting: { findMany: async () => [{ id: 'w1', guild: 'g1' }] },
    },
   },
  },
  resolveSchema: (setting: string) =>
   setting === builder.settingName ? { plugin: builder, schema: {} } : null,
  nonFatalError: () => undefined,
 } as never;

 const out = await replyTo.call(
  fake,
  {
   id: 'r2',
   op: 'design.usedBy',
   guildId: 'g1',
   userId: 'u1',
   setting: 'component-builder',
   rowId: '7',
  },
  'r2',
 );
 assert.deepEqual(out, {
  id: 'r2',
  ok: true,
  data: [{ setting: 'welcome', rowId: 'w1', field: 'welcomeDesign' }],
 });
});

const listed = async (
 toggles: string[],
 tables: Record<string, Record<string, unknown>[]>,
 extraToggles: string[] = [],
 extraTable = 'extraTable',
) => {
 const errors: string[] = [];
 const schemaOf = (table: string, columns: string[]) =>
  ({
   table,
   rowKey: 'id',
   multiRow: true,
   rowLabel: () => '',
   groups: [
    {
     id: 'main',
     label: () => 'Main',
     fields: [{ column: 'name', editor: EditorType.String, label: () => 'Name' }],
    },
    ...columns.map((column) => ({
     id: column,
     label: () => column,
     fields: [{ column, editor: EditorType.Boolean, label: () => column, headerToggle: true }],
    })),
   ],
  }) as unknown as SettingsSchemaDef;
 const def = schemaOf('mainTable', toggles);
 const plugin = {
  name: 'Demo',
  settingName: 'demo',
  settingsSchema: def,
  extraSchemas: { demo: def, 'demo-extra': schemaOf(extraTable, extraToggles) },
  dependencies: [],
  botKey: null,
  isLiveFor: () => true,
  t: async () => ({}),
  getCommands: () => ({ commands: [], settings: [] }),
 };
 const fake = {
  client: { plugins: [plugin] },
  tableClient: (table: string) => ({
   findMany: async () => {
    if (!tables[table] && table === 'broken') throw new Error('read failed');
    return [...(tables[table] ?? [])];
   },
  }),
  nonFatalError: (error: Error, context: string) => errors.push(`${context}: ${error.message}`),
 } as never;

 const [summary] = await listSettings.call(fake, 'g1');
 return { ...summary, errors };
};

test('list reports enabled from the first header toggle of the stored rows', async () => {
 assert.equal((await listed([], {})).enabled, true);
 assert.equal((await listed(['active', 'other'], {})).enabled, false);

 const out = await listed(['active', 'other'], {
  mainTable: [
   { active: false, other: false },
   { active: true, other: false },
  ],
 });
 assert.equal(out.enabled, true);
 assert.equal(out.rows, 2);
 assert.equal(
  (await listed(['active', 'other'], { mainTable: [{ active: false, other: true }] })).enabled,
  false,
 );
 assert.equal((await listed(['active'], { mainTable: [{ active: false }] })).enabled, false);
});

test('a truthy toggle value that is not true does not count as enabled', async () => {
 assert.equal((await listed(['active'], { mainTable: [{ active: 1 }] })).enabled, false);
});

test('list gives each extra its own enabled from its own table', async () => {
 const off = await listed(['active'], { mainTable: [{ active: true }] }, ['open']);
 assert.equal(off.enabled, true);
 assert.deepEqual(off.extras, [{ setting: 'demo-extra', title: 'demo-extra', enabled: false }]);

 const on = await listed(['active'], { extraTable: [{ open: true }] }, ['open']);
 assert.equal(on.enabled, false);
 assert.equal(on.extras[0].enabled, true);
});

test('a reordered extra on the same table follows its own first toggle, like goodbyeFirst', async () => {
 const welcome = await listed(
  ['welcomeActive', 'goodbyeActive'],
  { mainTable: [{ welcomeActive: true, goodbyeActive: false }] },
  ['goodbyeActive', 'welcomeActive'],
  'mainTable',
 );
 assert.equal(welcome.enabled, true);
 assert.equal(welcome.extras[0].enabled, false);

 const goodbye = await listed(
  ['welcomeActive', 'goodbyeActive'],
  { mainTable: [{ welcomeActive: false, goodbyeActive: true }] },
  ['goodbyeActive', 'welcomeActive'],
  'mainTable',
 );
 assert.equal(goodbye.enabled, false);
 assert.equal(goodbye.extras[0].enabled, true);
});

test('a failed table read falls back to no rows and is reported', async () => {
 const out = await listed(['active'], { mainTable: [{ active: true }] }, ['open'], 'broken');
 assert.equal(out.enabled, true);
 assert.equal(out.extras[0].enabled, false);
 assert.deepEqual(out.errors, ['settings.bridge: read failed']);
});

test('describe names the saved design of each picked field and nothing for None', async () => {
 const { fake, calls } = makeFake({
  multiRow: true,
  rows: [
   { id: 'a', guild: 'g1', design: 'c:7' },
   { id: 'b', guild: 'g1', design: 'none' },
  ],
 });
 const out = await describeSetting.call(fake, 'g1', 'demo');

 assert.equal(out.rows[0].values.design, 'c:7');
 assert.deepEqual(out.rows[0].designNames, { design: 'Big' });
 assert.deepEqual(out.rows[1].designNames, {});
 assert.equal(calls.designSelects.length, 1);
 assert.equal(calls.designSelects[0].components, undefined);
});

test('describe looks each picked design up once across rows', async () => {
 const { fake, calls } = makeFake({
  multiRow: true,
  rows: [
   { id: 'a', guild: 'g1', design: 'c:7' },
   { id: 'b', guild: 'g1', design: 'c:7' },
  ],
 });
 const out = await describeSetting.call(fake, 'g1', 'demo');

 assert.deepEqual(
  out.rows.map((row) => row.designNames),
  [{ design: 'Big' }, { design: 'Big' }],
 );
 assert.equal(calls.designSelects.length, 1);
});

test('describe fails when a design name lookup fails', async () => {
 const { fake } = makeFake({
  rows: [{ id: 'a', guild: 'g1', design: 'c:7' }],
  failDesignRead: true,
 });
 await assert.rejects(describeSetting.call(fake, 'g1', 'demo'), /design read failed/);
});

test('set of a saved design older than the 24 listed reaches the field write', async () => {
 const { fake, calls } = makeFake();

 await save(fake, 'design', 'c:7');
 assert.deepEqual(calls.updates, [{ design: 'c:7' }]);
});

test('set refuses a saved design value that is not a pick and writes nothing', async () => {
 const { fake, calls } = makeFake();

 for (const value of ['garbage', 'c:']) {
  await assert.rejects(
   save(fake, 'design', value),
   (e: BridgeError) => e.status === 422 && e.message === 'Not a saved design',
  );
 }
 assert.equal(calls.updates.length, 0);
});

test('set still refuses an unknown value of a plain option field', async () => {
 const { fake, calls } = makeFake();

 await assert.rejects(
  save(fake, 'link', 'r2'),
  (e: BridgeError) => e.status === 422 && e.message === 'Not one of the options',
 );
 assert.equal(calls.updates.length, 0);
});

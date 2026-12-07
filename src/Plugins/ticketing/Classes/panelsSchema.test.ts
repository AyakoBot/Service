import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Prisma } from '@ayako/database';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import createTranslator from '../../../Util/translator.js';
import {
 assertSchemaValid,
 type OptionsResolver,
 type RowGuardContext,
 type SettingsFieldDef,
} from '../../settings/SettingsSchema.js';
import { toJSONSafe } from '../../settings/Util/bridge.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import TicketPlugin from '../Plugin.js';

import { TicketSettingName } from './Enums.js';
import panelsSchema from './panelsSchema.js';

const G = '1';
const OTHER_G = '2';

const systems = [
 { id: new Prisma.Decimal('1700000000001'), guild: G, name: 'Support' },
 { id: new Prisma.Decimal('1700000000002'), guild: G, name: '' },
 { id: new Prisma.Decimal('1700000000003'), guild: OTHER_G, name: 'Elsewhere' },
];

const fieldOf = (column: string) =>
 panelsSchema.groups.flatMap((group) => group.fields).find((f) => f.column === column) as
  | SettingsFieldDef
  | undefined;

const makeCtx = () => {
 const updates: unknown[] = [];
 const t = { ...createTranslator(en), base: createTranslator(base) };
 const ctx = {
  client: {
   db: {
    client: {
     ticketSetting: {
      findMany: async ({ where }: { where: { guild: string } }) =>
       systems.filter((row) => row.guild === where.guild),
     },
     ticketPanel: {
      updateMany: async (args: unknown) => {
       updates.push(args);
       return { count: 1 };
      },
     },
    },
   },
  },
  plugin: { t: async () => t },
  guildId: G,
 } as unknown as RowGuardContext;
 return { ctx, updates };
};

test('the panel schema is valid and registered on the plugin', () => {
 assert.doesNotThrow(() => assertSchemaValid(panelsSchema));

 const plugin = new TicketPlugin({ cache: { on: () => undefined } } as never);
 assert.equal(plugin.extraSchemas?.[TicketSettingName.Panels], panelsSchema);
 assert.equal(TicketSettingName.Panels, 'ticket-panels');
});

test('offers only the ticket systems of this server', async () => {
 const { ctx } = makeCtx();
 const options = await (fieldOf('kinds')?.options as OptionsResolver)(ctx);

 assert.deepEqual(options, [
  { label: 'Support', value: '1700000000001' },
  { label: 'Ticket system #0002', value: '1700000000002' },
 ]);
});

test('refuses an empty or cleared kind list', () => {
 const validate = fieldOf('kinds')?.validate;
 const refused = { ok: false, reason: 'Pick at least one ticket kind for this panel.' };

 assert.deepEqual(validate?.([], {}), refused);
 assert.deepEqual(validate?.(null, {}), refused);
 assert.equal(validate?.(['1700000000001'], {}).ok, true);
});

test('describes Decimal kinds as strings that match the option values', async () => {
 const { ctx } = makeCtx();
 const row = { id: new Prisma.Decimal('5'), guild: G, kinds: systems.slice(0, 2).map((s) => s.id) };

 assert.deepEqual(toJSONSafe(row.kinds), [1700000000001, 1700000000002]);

 const read = toJSONSafe(await fieldOf('kinds')?.virtual?.read(row, ctx));
 const options = await (fieldOf('kinds')?.options as OptionsResolver)(ctx);
 assert.deepEqual(
  read,
  options.map((option) => option.value),
 );
});

test('writes the kinds scoped to the row and the server', async () => {
 const { ctx, updates } = makeCtx();
 const row = { id: new Prisma.Decimal('5'), guild: G, kinds: [] };

 assert.deepEqual(await fieldOf('kinds')?.virtual?.write(['1700000000001'], row, ctx), {
  ok: true,
 });
 assert.deepEqual(updates, [
  { where: { id: row.id, guild: G }, data: { kinds: ['1700000000001'] } },
 ]);
});

test('labels a row by its channel or its id', () => {
 const t = { ...createTranslator(en), base: createTranslator(base) };
 const label = panelsSchema.rowLabel as unknown as (t: unknown, row: unknown) => string;

 assert.equal(label(t, { id: new Prisma.Decimal('5'), channel: '10' }), '<#10>');
 assert.equal(label(t, { id: new Prisma.Decimal('5'), channel: null }), '#5');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Prisma } from '@ayako/database';
import { ButtonStyle, ComponentType } from 'discord-api-types/v10';

import { getDesign, setDesign, usedBy } from './bridgeDesigns.js';

type Row = Record<string, unknown>;

const embedSetting = 'embed-builder';
const componentSetting = 'component-builder';

const keyText = new Proxy({}, { get: (_target, key) => () => String(key) });
const t = { errors: keyText, base: { errors: keyText } };

const text = (content: string) => ({ type: ComponentType.TextDisplay, content });
const button = (customId: string) => ({
 type: ComponentType.Button,
 style: ButtonStyle.Secondary,
 custom_id: customId,
 label: 'Go',
});
const row = (customId: string) => [
 { type: ComponentType.ActionRow, components: [button(customId)] },
];

const makeFake = () => {
 const calls = {
  finds: 0,
  updates: [] as { table: string; where: Row; data: Row }[],
  usage: [] as Row[],
 };
 const welcomeRows: Row[] = [
  { id: 'w1', guild: 'g1', welcomeComponentsId: new Prisma.Decimal(300) },
  { id: 'w2', guild: 'g2', welcomeComponentsId: new Prisma.Decimal(300) },
 ];
 const tables: Record<string, Record<string, Row>> = {
  customEmbed: {
   '123': { id: new Prisma.Decimal(123), guild: 'g1', name: 'Hi', embed: { title: 'x' } },
   '124': { id: new Prisma.Decimal(124), guild: 'g1', name: 'Blank', embed: null },
   '200': { id: new Prisma.Decimal(200), guild: 'g2', name: 'Other', embed: { title: 'y' } },
  },
  customComponents: {
   '300': { id: new Prisma.Decimal(300), guild: 'g1', name: 'Tree', components: [text('a')] },
   '400': { id: new Prisma.Decimal(400), guild: 'g2', name: 'Other', components: [text('b')] },
  },
 };

 const delegate = (table: string) => ({
  findUnique: async ({ where }: { where: { id: string } }) => {
   calls.finds += 1;
   return tables[table][where.id] ?? null;
  },
  update: async ({ where, data }: { where: { id: string }; data: Row }) => {
   calls.updates.push({ table, where, data });
   return { ...tables[table][where.id], ...data };
  },
 });

 const live = (settingName: string, extra: Row = {}) => ({
  settingName,
  isLiveFor: (guildId: string) => guildId === 'g1',
  t: async () => t,
  ...extra,
 });
 const plugins = [
  live(embedSetting),
  live(componentSetting, { bindings: { claims: (id: string) => id === 'ticket/open' } }),
  live('welcome', {
   name: 'Welcome',
   settingsSchema: {
    table: 'welcomeSetting',
    groups: [
     {
      id: 'main',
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
  }),
 ];

 const fake = {
  client: {
   plugins,
   db: {
    client: {
     customEmbed: delegate('customEmbed'),
     customComponents: delegate('customComponents'),
     welcomeSetting: {
      findMany: async ({ where }: { where: Row }) => {
       calls.usage.push(where);
       return welcomeRows.filter((entry) => entry.guild === where.guild);
      },
     },
    },
   },
  },
  resolveSchema: (setting: string) => {
   const plugin = plugins.find((p) => p.settingName === setting);
   return plugin ? { plugin, schema: {} } : null;
  },
 } as never;

 return { fake, calls };
};

const get = (fake: never, setting: string, rowId: string, guildId = 'g1') =>
 getDesign.call(fake, { guildId, setting, rowId });

const put = (fake: never, setting: string, rowId: string, json: unknown) =>
 setDesign.call(fake, { guildId: 'g1', setting, rowId, json });

const refused = (status: number, error?: string, path?: string) => (e: unknown) => {
 const { status: s, message, path: p } = e as { status: number; message: string; path?: string };
 assert.equal(s, status);
 if (error !== undefined) assert.equal(message, error);
 assert.equal(p, path);
 return true;
};

test('getDesign returns the row with a string id and its json', async () => {
 const { fake } = makeFake();
 assert.deepEqual(await get(fake, embedSetting, '123'), {
  id: '123',
  name: 'Hi',
  json: { title: 'x' },
 });
 assert.deepEqual(await get(fake, componentSetting, '300'), {
  id: '300',
  name: 'Tree',
  json: [text('a')],
 });
 assert.deepEqual(await get(fake, embedSetting, '124'), { id: '124', name: 'Blank', json: null });
});

test('getDesign answers 404 for a foreign, bad or missing row and for other settings', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(get(fake, embedSetting, '200'), refused(404, 'Unknown design'));
 await assert.rejects(get(fake, componentSetting, '400'), refused(404, 'Unknown design'));
 await assert.rejects(get(fake, embedSetting, '999'), refused(404, 'Unknown design'));

 const finds = calls.finds;
 await assert.rejects(get(fake, embedSetting, 'abc'), refused(404, 'Unknown design'));
 await assert.rejects(get(fake, embedSetting, '1 OR 1'), refused(404, 'Unknown design'));
 await assert.rejects(get(fake, embedSetting, '1'.repeat(21)), refused(404, 'Unknown design'));
 assert.equal(calls.finds, finds);

 await assert.rejects(get(fake, 'welcome', '123'), refused(404, 'Unknown setting'));
 await assert.rejects(get(fake, 'constructor', '123'), refused(404, 'Unknown setting'));
 await assert.rejects(get(fake, embedSetting, '123', 'g2'), refused(404));
});

test('setDesign refuses null, foreign rows and bad ids before writing', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(
  put(fake, embedSetting, '123', null),
  refused(422, 'Nothing to save, delete the design instead'),
 );
 await assert.rejects(put(fake, embedSetting, '200', { title: 'x' }), refused(404));
 await assert.rejects(put(fake, componentSetting, '400', [text('x')]), refused(404));
 await assert.rejects(put(fake, embedSetting, 'abc', { title: 'x' }), refused(404));
 assert.equal(calls.updates.length, 0);
});

test('setDesign names the failing component by its path', async () => {
 const { fake, calls } = makeFake();
 const nested = [
  {
   type: ComponentType.Container,
   components: [
    text('a'),
    { type: ComponentType.Separator },
    {
     type: ComponentType.Section,
     components: [text('b'), text('')],
     accessory: button('c-go'),
    },
   ],
  },
 ];
 await assert.rejects(
  put(fake, componentSetting, '300', nested),
  refused(422, 'emptyContent', '0.2.1'),
 );
 await assert.rejects(
  put(fake, componentSetting, '300', row('foo')),
  refused(422, 'customIdPrefix', '0.0'),
 );
 await assert.rejects(
  put(fake, componentSetting, '300', [
   { type: ComponentType.File, file: { url: 'attachment://a' } },
  ]),
  refused(422, 'unsupportedComponent', '0'),
 );
 await assert.rejects(
  put(fake, componentSetting, '300', [{ type: ComponentType.ActionRow, components: 'x' }]),
  refused(422, 'rowFull', '0'),
 );
 assert.equal(calls.updates.length, 0);
});

test('setDesign stores a bound button and media placeholders as typed', async () => {
 const { fake, calls } = makeFake();
 assert.deepEqual(await put(fake, componentSetting, '300', row('ticket/open')), {
  id: '300',
  name: 'Tree',
  json: row('ticket/open'),
 });

 const gallery = [{ type: ComponentType.MediaGallery, items: [{ media: { url: '{{gif}}' } }] }];
 assert.deepEqual((await put(fake, componentSetting, '300', gallery)).json, gallery);

 const embed = { description: 'x', image: { url: '{{gif}}' } };
 assert.deepEqual(await put(fake, embedSetting, '123', embed), {
  id: '123',
  name: 'Hi',
  json: embed,
 });

 assert.deepEqual(
  calls.updates.map((u) => [u.table, u.where]),
  [
   ['customComponents', { id: '300' }],
   ['customComponents', { id: '300' }],
   ['customEmbed', { id: '123' }],
  ],
 );
 assert.deepEqual(calls.updates[2].data, { embed });
});

test('setDesign refuses empty and malformed designs with 422, never a TypeError', async () => {
 const { fake, calls } = makeFake();
 const empty = 'Add some content before saving';
 await assert.rejects(put(fake, embedSetting, '123', {}), refused(422, empty));
 await assert.rejects(put(fake, componentSetting, '300', []), refused(422, empty));
 await assert.rejects(put(fake, embedSetting, '123', []), refused(422, 'invalidJson'));
 await assert.rejects(put(fake, componentSetting, '300', {}), refused(422, 'invalidJson'));

 for (const embed of [
  { author: {} },
  { fields: [{}] },
  { title: 5 },
  { color: 'red' },
  { title: 'x', timestamp: 'not a date' },
 ]) {
  await assert.rejects(put(fake, embedSetting, '123', embed), refused(422, 'invalidJson'));
 }
 await assert.rejects(
  put(fake, embedSetting, '123', { title: 'x'.repeat(257) }),
  refused(422, 'tooLong'),
 );
 assert.equal(calls.updates.length, 0);
});

test('setDesign refuses embeds Discord would reject', async () => {
 const { fake, calls } = makeFake();
 for (const embed of [
  { image: { url: 'example.com/a.png' } },
  { title: 'x', url: '{{gif}}' },
  { title: 'x', author: { name: 'a', url: 'ftp://a.b' } },
  { title: 'x', footer: { text: 'f', icon_url: 'nope' } },
  { title: 'x', thumbnail: { url: '' } },
 ]) {
  await assert.rejects(put(fake, embedSetting, '123', embed), refused(422, 'invalidUrl'));
 }
 await assert.rejects(
  put(fake, embedSetting, '123', { fields: [{ name: '', value: '' }] }),
  refused(422, 'emptyField'),
 );
 await assert.rejects(
  put(fake, embedSetting, '123', { fields: [{ name: 'n', value: '' }] }),
  refused(422, 'emptyField'),
 );
 await assert.rejects(
  put(fake, embedSetting, '123', {
   description: 'd'.repeat(4096),
   fields: [
    { name: 'n', value: 'v'.repeat(1024) },
    { name: 'n', value: 'v'.repeat(879) },
   ],
  }),
  refused(422, 'tooLong'),
 );
 assert.equal(calls.updates.length, 0);

 const fits = {
  description: 'd'.repeat(4096),
  fields: [
   { name: 'n', value: 'v'.repeat(1024) },
   { name: 'n', value: 'v'.repeat(877) },
  ],
  thumbnail: { url: '{{servericon}}' },
  author: { name: 'a', icon_url: 'https://a.b/c.png' },
 };
 assert.deepEqual((await put(fake, embedSetting, '123', fits)).json, fits);
});

test('setDesign treats null as absent and stores no nulls', async () => {
 const { fake, calls } = makeFake();
 const pasted = {
  title: 'x',
  color: null,
  url: null,
  author: { name: 'a', url: null, icon_url: null },
  footer: { text: 'f', icon_url: null },
  image: null,
  fields: [{ name: 'n', value: 'v', inline: null }],
 };
 const stored = {
  title: 'x',
  author: { name: 'a' },
  footer: { text: 'f' },
  fields: [{ name: 'n', value: 'v' }],
 };
 assert.deepEqual((await put(fake, embedSetting, '123', pasted)).json, stored);
 assert.deepEqual(calls.updates[0].data, { embed: stored });
});

const uses = (fake: never, setting: string, rowId: string, guildId = 'g1') =>
 usedBy.call(fake, { guildId, setting, rowId });

test("usedBy lists the guild's rows that point at the design", async () => {
 const { fake, calls } = makeFake();
 assert.deepEqual(await uses(fake, componentSetting, '300'), [
  { setting: 'welcome', rowId: 'w1', field: 'welcomeDesign' },
 ]);
 assert.deepEqual(calls.usage, [
  {
   guild: 'g1',
   OR: [{ welcomeComponentsId: '300' }, { welcomeComponentsId: null, welcomeComponents: 'Tree' }],
  },
 ]);
});

test("usedBy answers 404 for another guild's, a bad or a missing design", async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(uses(fake, componentSetting, '400'), refused(404, 'Unknown design'));
 await assert.rejects(uses(fake, embedSetting, '200'), refused(404, 'Unknown design'));
 await assert.rejects(uses(fake, embedSetting, 'abc'), refused(404, 'Unknown design'));
 await assert.rejects(uses(fake, embedSetting, '999'), refused(404, 'Unknown design'));
 await assert.rejects(uses(fake, 'welcome', '300'), refused(404, 'Unknown setting'));
 await assert.rejects(uses(fake, componentSetting, '300', 'g2'), refused(404));
 assert.equal(calls.usage.length, 0);
});

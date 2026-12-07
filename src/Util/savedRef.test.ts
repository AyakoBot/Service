import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Prisma } from '@ayako/database';

import type Client from '../Classes/Client.js';
import type { OptionsResolver, RowGuardContext } from '../Plugins/settings/SettingsSchema.js';

import {
 designRefs,
 noSavedDesign,
 resolveSavedContent,
 savedDesignField,
 savedDesignName,
} from './savedRef.js';

interface Design {
 id: string;
 name: string;
 embed?: object;
 components?: unknown[];
}

const matches = (design: Design, where: Record<string, unknown>): boolean =>
 (where.id === undefined || design.id === where.id) &&
 (where.name === undefined || design.name === where.name);

const stub = (embeds: Design[], components: Design[]) => {
 const updates: { where: Record<string, unknown>; data: Record<string, unknown> }[] = [];
 const table = (rows: Design[]) => ({
  findMany: async () => rows,
  findFirst: async ({ where }: { where: Record<string, unknown> }) =>
   rows.find((row) => matches(row, where)) ?? null,
 });

 const ctx = {
  guildId: 'G1',
  client: {
   db: {
    client: {
     customEmbed: table(embeds),
     customComponents: table(components),
     welcomeSetting: {
      updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
       updates.push(args);
       return { count: 1 };
      },
     },
    },
   },
  },
  plugin: {
   t: async () => ({
    base: {
     t: { None: () => 'None' },
     savedDesigns: {
      embed: () => 'Embed',
      components: () => 'Components V2',
      truncated: ({ shown, total }: { shown: string; total: string }) => `${shown} of ${total}`,
      notFound: () => 'Gone',
      tooLarge: ({ count, limit }: { count: string; limit: string }) => `${count} > ${limit}`,
      tooLargeReason: ({ count, limit }: { count: string; limit: string }) =>
       `Too big: ${count} > ${limit}`,
     },
    },
   }),
  },
 } as unknown as RowGuardContext;

 return { ctx, updates };
};

const field = savedDesignField('welcomeSetting', {
 embed: 'welcomeEmbed',
 components: 'welcomeComponents',
});

const options = (ctx: RowGuardContext) => (field.options as OptionsResolver)(ctx);

const cleared = {
 welcomeEmbed: null,
 welcomeEmbedId: null,
 welcomeComponents: null,
 welcomeComponentsId: null,
};

test('lists None first, then every saved design newest first with its kind', async () => {
 const { ctx } = stub(
  [{ id: '100', name: 'Old card' }, { id: '300', name: 'New card' }],
  [{ id: '200', name: 'Layout' }],
 );

 assert.deepEqual(await options(ctx), [
  { label: 'None', value: noSavedDesign },
  { label: 'New card', value: 'e:300', description: 'Embed' },
  { label: 'Layout', value: 'c:200', description: 'Components V2' },
  { label: 'Old card', value: 'e:100', description: 'Embed' },
 ]);
});

test('caps the list at 25 options and says so on None', async () => {
 const embeds = Array.from({ length: 30 }, (_, index) => ({
  id: String(1000 + index),
  name: `Design ${index}`,
 }));
 const listed = await options(stub(embeds, []).ctx);

 assert.equal(listed.length, 25);
 assert.deepEqual(listed[0], { label: 'None', value: noSavedDesign, description: '24 of 30' });
 assert.equal(listed[1]?.value, 'e:1029');
});

test('names the table and columns it edits', () => {
 assert.deepEqual(field.savedDesign, {
  table: 'welcomeSetting',
  embed: 'welcomeEmbed',
  components: 'welcomeComponents',
 });
});

test('reads back whichever column is set, components first', async () => {
 const { ctx } = stub([{ id: '1', name: 'Card' }], [{ id: '2', name: 'Layout' }]);
 const read = field.virtual!.read;

 assert.equal(await read({ welcomeEmbed: 'Card', welcomeComponents: null }, ctx), 'e:1');
 assert.equal(await read({ welcomeEmbed: null, welcomeComponents: 'Layout' }, ctx), 'c:2');
 assert.equal(await read({ welcomeEmbed: null, welcomeComponents: null }, ctx), '');
 assert.equal(await read({ welcomeEmbed: 'Deleted', welcomeComponents: null }, ctx), '');
});

test('reads the id before the name and falls back to the name when the id is null', async () => {
 const { ctx } = stub(
  [{ id: '1', name: 'Card' }],
  [
   { id: '2', name: 'Layout' },
   { id: '7', name: 'Big' },
  ],
 );
 const read = field.virtual!.read;
 const seven = new Prisma.Decimal(7);

 assert.equal(await read({ welcomeComponents: 'Layout', welcomeComponentsId: seven }, ctx), 'c:7');
 assert.equal(await read({ welcomeComponents: 'Layout', welcomeComponentsId: null }, ctx), 'c:2');
 assert.equal(
  await read({ welcomeEmbed: 'Gone', welcomeEmbedId: new Prisma.Decimal(1) }, ctx),
  'e:1',
 );
});

test('a pick writes its id and name and clears the other kind, None clears all four', async () => {
 const { ctx, updates } = stub([{ id: '1', name: 'Card' }], [{ id: '7', name: 'Big' }]);
 const row = { id: 'R1', welcomeEmbed: 'Card', welcomeEmbedId: '1' };

 assert.deepEqual(await field.virtual!.write('c:7', row, ctx), { ok: true });
 assert.deepEqual(await field.virtual!.write(noSavedDesign, row, ctx), { ok: true });
 assert.deepEqual(updates, [
  {
   where: { id: 'R1', guild: 'G1' },
   data: { ...cleared, welcomeComponents: 'Big', welcomeComponentsId: '7' },
  },
  { where: { id: 'R1', guild: 'G1' }, data: cleared },
 ]);
});

test('picking None after a design was set does not bring it back through the name', async () => {
 const { ctx, updates } = stub([], [{ id: '7', name: 'Big' }]);
 const row = { id: 'R1', welcomeComponents: 'Big', welcomeComponentsId: '7' };

 await field.virtual!.write(noSavedDesign, row, ctx);
 assert.equal(await field.virtual!.read({ ...row, ...updates[0]!.data }, ctx), '');
});

test('refuses a design that no longer exists and writes nothing', async () => {
 const { ctx, updates } = stub([], []);

 assert.deepEqual(await field.virtual!.write('e:9', { id: 'R1' }, ctx), {
  ok: false,
  reason: 'Gone',
 });
 assert.equal(updates.length, 0);
});

test('refuses a non-numeric design id without querying', async () => {
 const { ctx, updates } = stub([{ id: 'abc', name: 'Odd' }], []);

 assert.deepEqual(await field.virtual!.write('e:abc', { id: 'R1' }, ctx), {
  ok: false,
  reason: 'Gone',
 });
 assert.equal(updates.length, 0);
});

const components = (count: number) =>
 Array.from({ length: count }, () => ({ type: 10, content: 'x' }));

test('marks and refuses a components design too large for the spot', async () => {
 const reserved = savedDesignField('welcomeSetting', {
  embed: 'welcomeEmbed',
  components: 'welcomeComponents',
 }, 2);
 const { ctx, updates } = stub(
  [],
  [
   { id: '2', name: 'Fits', components: components(38) },
   { id: '1', name: 'Huge', components: components(39) },
  ],
 );

 const listed = await (reserved.options as OptionsResolver)(ctx);
 assert.deepEqual(listed.slice(1), [
  { label: 'Fits', value: 'c:2', description: 'Components V2' },
  { label: 'Huge', value: 'c:1', description: 'Components V2 · 39 > 38' },
 ]);

 assert.deepEqual(await reserved.virtual.write('c:1', { id: 'R1' }, ctx), {
  ok: false,
  reason: 'Too big: 39 > 38',
 });
 assert.deepEqual(await reserved.virtual.write('c:2', { id: 'R1' }, ctx), { ok: true });
 assert.equal(updates.length, 1);
});

test('names the picked design, or null for None and unknown picks', async () => {
 const { ctx } = stub([{ id: '1', name: 'Card' }], [{ id: '7', name: 'Big' }]);

 assert.equal(await savedDesignName(ctx, 'c:7'), 'Big');
 assert.equal(await savedDesignName(ctx, 'e:1'), 'Card');
 assert.equal(await savedDesignName(ctx, 'e:7'), null);
 assert.equal(await savedDesignName(ctx, noSavedDesign), null);
});

test('designRefs turns set ids into strings and keeps missing ids null', () => {
 const columns = { embed: 'panelEmbed', components: 'panelComponents' };
 const id = new Prisma.Decimal(1733500000000);

 assert.deepEqual(designRefs({ panelEmbed: 'Card', panelEmbedId: id }, columns), {
  embed: 'Card',
  components: null,
  embedId: '1733500000000',
  componentsId: null,
 });
 assert.deepEqual(designRefs({ panelEmbed: null, panelEmbedId: null }, columns), {
  embed: null,
  components: null,
  embedId: null,
  componentsId: null,
 });
});

test('resolveSavedContent prefers the id over a stale name, else falls back to it', async () => {
 const big = [{ type: 10, content: 'big' }];
 const small = [{ type: 10, content: 'small' }];
 const { ctx } = stub(
  [{ id: '1', name: 'Card', embed: { title: 'Card' } }],
  [
   { id: '7', name: 'Big', components: big },
   { id: '8', name: 'Small', components: small },
  ],
 );
 const client = ctx.client as unknown as Client;
 const none = { embed: null, embedId: null, components: null, componentsId: null };

 assert.deepEqual(
  await resolveSavedContent.call(client, 'G1', { ...none, components: 'Small', componentsId: '7' }),
  { components: big },
 );
 assert.deepEqual(await resolveSavedContent.call(client, 'G1', { ...none, components: 'Small' }), {
  components: small,
 });
 assert.deepEqual(
  await resolveSavedContent.call(client, 'G1', { ...none, embed: 'Gone', embedId: '1' }),
  { embed: { title: 'Card' } },
 );
 assert.equal(await resolveSavedContent.call(client, 'G1', none), null);
});

test('resolveSavedContent prefers components when both ids are set and ignores a bad id', async () => {
 const tree = [{ type: 10, content: 'tree' }];
 const { ctx } = stub(
  [{ id: '1', name: 'Card', embed: { title: 'Card' } }],
  [{ id: '8', name: 'Tree', components: tree }],
 );
 const client = ctx.client as unknown as Client;
 const none = { embed: null, embedId: null, components: null, componentsId: null };

 assert.deepEqual(
  await resolveSavedContent.call(client, 'G1', { ...none, embedId: '1', componentsId: '8' }),
  { components: tree },
 );
 assert.deepEqual(
  await resolveSavedContent.call(client, 'G1', { ...none, components: 'Tree', componentsId: 'x' }),
  { components: tree },
 );
 assert.deepEqual(
  await resolveSavedContent.call(client, 'G1', { ...none, embed: 'Card', embedId: '1 OR 1' }),
  { embed: { title: 'Card' } },
 );
});

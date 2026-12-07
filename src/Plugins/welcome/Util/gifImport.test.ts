import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PermissionHydrator, RequestHandlerError } from '@ayako/api';
import { PermissionFlagsBits } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import { GreetingKind } from '../Classes/Enums.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import WelcomePlugin from '../Plugin.js';

import * as gifImport from './gifImport.js';

const G = '1';
const CHANNEL = '10';
const A = 'https://example.com/a.gif';
const B = 'https://example.com/b.png';

const { ViewChannel, ReadMessageHistory, ManageGuild } = PermissionFlagsBits;

const makePlugin = (
 opts: { pages?: unknown[]; nsfw?: boolean; stored?: number; onPage?: () => void } = {},
) => {
 const calls: Record<string, unknown[]> = {
  getMessages: [],
  createMany: [],
  findMany: [],
  deleteMany: [],
 };
 const role = (id: string, permissions: bigint) => ({ id, permissions: String(permissions) });
 const roles = [role(G, ViewChannel | ReadMessageHistory), role('manager', ManageGuild)];
 const memberRoles: Record<string, string[]> = { viewer: [], manager: ['manager'], bot: [] };

 const cache = {
  on: () => undefined,
  channels: {
   get: async (id: string) =>
    id === CHANNEL
     ? { id, guild_id: G, nsfw: !!opts.nsfw, permission_overwrites: [] }
     : null,
  },
  threads: { get: async () => null },
  guilds: { get: async (id: string) => (id === G ? { id: G, owner_id: 'owner' } : null) },
  roles: { getAll: async (id: string) => (id === G ? roles : []) },
  members: {
   get: async (guildId: string, userId: string) =>
    guildId === G && memberRoles[userId]
     ? { user_id: userId, roles: memberRoles[userId], communication_disabled_until: null }
     : null,
  },
 };

 const refuse = async () => {
  throw new Error('Unknown');
 };
 const hydrator = new PermissionHydrator(cache as never, {} as never);
 hydrator.guilds = { getMember: refuse, get: refuse, getRoles: refuse } as never;
 hydrator.channels = { get: refuse } as never;

 const pages = [...(opts.pages ?? [])];
 const api = {
  botId: 'bot',
  guilds: { util: { hydrator } },
  channels: {
   getMessages: async (channelId: string, query: unknown) => {
    calls.getMessages.push([channelId, query]);
    opts.onPage?.();
    return pages.shift() ?? [];
   },
  },
 };

 const welcomeGif = {
  createMany: async (args: { data: { url: string }[] }) => {
   calls.createMany.push(args.data.map((row) => row.url));
   return { count: args.data.length - (opts.stored ?? 0) };
  },
  count: async () => 30,
  findMany: async (args: unknown) => {
   calls.findMany.push(args);
   return [{ id: 'g1', url: A }];
  },
  deleteMany: async (args: { where: { id: string } }) => {
   calls.deleteMany.push(args.where);
   return { count: args.where.id === 'gone' ? 0 : 1 };
  },
 };

 const t = { ...createTranslator(en), base: createTranslator(base) };
 const client = { cache, db: { client: { welcomeGif } } };
 const plugin = Object.assign(new WelcomePlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G,
  getAPI: async () => api,
  t: async () => t,
 }) as unknown as WelcomePlugin;

 return { plugin, calls };
};

const message = (id: string, ...urls: string[]) => ({
 id,
 content: urls.join(' '),
 embeds: [],
 attachments: [],
});

const fullPage = (start: number, ...urls: string[]) =>
 Array.from({ length: 100 }, (_, i) => message(String(start + i), ...(i ? [] : urls)));

test('the plugin methods return what the import functions return', async () => {
 const { plugin } = makePlugin();

 assert.deepEqual(
  await plugin.checkGifImport(G, 'manager', GreetingKind.Welcome, CHANNEL),
  await gifImport.checkGifImport.call(plugin, G, 'manager', GreetingKind.Welcome, CHANNEL),
 );
 assert.deepEqual(
  await plugin.listPoolGifs(G, 'manager', GreetingKind.Welcome, 0),
  await gifImport.listPoolGifs.call(plugin, G, 'manager', GreetingKind.Welcome, 0),
 );
 assert.deepEqual(
  await plugin.runGifImport(G, 'manager', GreetingKind.Welcome, CHANNEL),
  await gifImport.runGifImport.call(plugin, G, 'manager', GreetingKind.Welcome, CHANNEL),
 );
 assert.equal(
  await plugin.deletePoolGif(G, 'manager', GreetingKind.Welcome, 'g1'),
  await gifImport.deletePoolGif.call(plugin, G, 'manager', GreetingKind.Welcome, 'g1'),
 );
});

test('builds the import card', async () => {
 const { plugin } = makePlugin();
 const card = await plugin.checkGifImport(G, 'manager', GreetingKind.Welcome, CHANNEL);

 assert.deepEqual(card, {
  title: 'Import GIFs',
  rows: [
   { label: 'Pool', value: 'Welcome' },
   { label: 'Channel', value: CHANNEL },
   { label: 'Scan limit', value: '1000 messages' },
  ],
  consequences: [
   'Saves image links from the newest 1000 messages.',
   'Imported images can appear in the welcome message.',
   'Links can be removed again from the GIF list.',
  ],
  channels: [CHANNEL],
 });
});

test('names the goodbye message on a goodbye card', async () => {
 const { plugin } = makePlugin();
 const card = await plugin.checkGifImport(G, 'manager', GreetingKind.Goodbye, CHANNEL);

 assert.equal(card.rows[0].value, 'Goodbye');
 assert.deepEqual(card.consequences, [
  'Saves image links from the newest 1000 messages.',
  'Imported images can appear in the goodbye message.',
  'Links can be removed again from the GIF list.',
 ]);
});

test('refuses an age-restricted channel before reading it', async () => {
 const { plugin, calls } = makePlugin({ nsfw: true, pages: [[message('1', A)]] });
 const restricted = refusal(
  422,
  'Age-restricted channel',
  'Images cannot be imported from an age-restricted channel.',
 );
 await assert.rejects(
  plugin.checkGifImport(G, 'manager', GreetingKind.Welcome, CHANNEL),
  restricted,
 );
 await assert.rejects(plugin.runGifImport(G, 'manager', GreetingKind.Welcome, CHANNEL), restricted);
 assert.equal(calls.getMessages.length, 0);
});

test('refuses every function without Manage Server', async () => {
 const { plugin, calls } = makePlugin({ pages: [[message('1', A)]] });
 const denied = refusal(403, 'Missing Manage Server', 'You need the Manage Server permission.');
 await assert.rejects(plugin.checkGifImport(G, 'viewer', GreetingKind.Welcome, CHANNEL), denied);
 await assert.rejects(plugin.runGifImport(G, 'viewer', GreetingKind.Welcome, CHANNEL), denied);
 await assert.rejects(plugin.listPoolGifs(G, 'viewer', GreetingKind.Welcome, 0), denied);
 await assert.rejects(plugin.deletePoolGif(G, 'viewer', GreetingKind.Welcome, 'g1'), denied);
 assert.equal(calls.getMessages.length + calls.deleteMany.length, 0);
});

test('counts a link seen in several messages once', async () => {
 const { plugin, calls } = makePlugin({
  pages: [fullPage(1000, A), [message('1', A, B), message('2', B)]],
 });
 const { result, summary } = await plugin.runGifImport(G, 'manager', GreetingKind.Welcome, CHANNEL);

 assert.deepEqual(result, { scanned: 102, found: 2, added: 2, alreadySaved: 0, partial: false });
 assert.deepEqual(calls.createMany, [[A, B]]);
 assert.deepEqual(calls.getMessages, [
  [CHANNEL, { limit: 100, before: undefined }],
  [CHANNEL, { limit: 100, before: '1099' }],
 ]);
 assert.equal(summary, 'Images added: 2. Already saved: 0. Messages scanned: 102.');
});

test('stops at a failed page and saves what it has', async () => {
 const { plugin, calls } = makePlugin({
  pages: [fullPage(1000, A), new RequestHandlerError({ guildId: G }, 'refused'), [message('1', B)]],
 });
 const { result, summary } = await plugin.runGifImport(G, 'manager', GreetingKind.Goodbye, CHANNEL);

 assert.deepEqual(result, { scanned: 100, found: 1, added: 1, alreadySaved: 0, partial: true });
 assert.equal(
  summary,
  'Images added: 1. Already saved: 0. Messages scanned: 100. The scan stopped early.',
 );
 assert.deepEqual(calls.createMany, [[A]]);
 assert.equal(calls.getMessages.length, 2);
});

test('reports links already in the pool', async () => {
 const { plugin, calls } = makePlugin({ stored: 1, pages: [[message('1', A, B)]] });
 const { result } = await plugin.runGifImport(G, 'manager', GreetingKind.Welcome, CHANNEL);

 assert.deepEqual(result, { scanned: 1, found: 2, added: 1, alreadySaved: 1, partial: false });
 assert.equal(calls.getMessages.length, 1);
});

test('lists a page of the pool', async () => {
 const { plugin, calls } = makePlugin();
 const listed = await plugin.listPoolGifs(G, 'manager', GreetingKind.Goodbye, 1);

 assert.deepEqual(listed, { total: 30, items: [{ id: 'g1', url: A }] });
 assert.deepEqual(calls.findMany, [
  {
   where: { guild: G, kind: GreetingKind.Goodbye },
   orderBy: { id: 'asc' },
   select: { id: true, url: true },
   skip: 25,
   take: 25,
  },
 ]);
});

test('deletes only within the guild and pool', async () => {
 const { plugin, calls } = makePlugin();

 assert.equal(await plugin.deletePoolGif(G, 'manager', GreetingKind.Goodbye, 'g1'), true);
 assert.equal(await plugin.deletePoolGif(G, 'manager', GreetingKind.Goodbye, 'gone'), false);
 assert.deepEqual(calls.deleteMany, [
  { id: 'g1', guild: G, kind: GreetingKind.Goodbye },
  { id: 'gone', guild: G, kind: GreetingKind.Goodbye },
 ]);
});

test('stops when the time budget runs out', async (t) => {
 let now = 0;
 t.mock.method(Date, 'now', () => now);
 const { plugin, calls } = makePlugin({
  pages: [fullPage(1000, A), fullPage(2000, B)],
  onPage: () => {
   now += 20_000;
  },
 });
 const { result } = await plugin.runGifImport(G, 'manager', GreetingKind.Welcome, CHANNEL);

 assert.deepEqual(result, { scanned: 100, found: 1, added: 1, alreadySaved: 0, partial: true });
 assert.equal(calls.getMessages.length, 1);
});

test('rejects an unknown pool and a non-string id', async () => {
 const { plugin, calls } = makePlugin();
 const invalid = refusal(400, 'Invalid request');
 const kind = 'other' as GreetingKind;
 await assert.rejects(plugin.checkGifImport(G, 'manager', kind, CHANNEL), invalid);
 await assert.rejects(plugin.listPoolGifs(G, 'manager', kind, 0), invalid);
 await assert.rejects(plugin.deletePoolGif(G, 'manager', kind, 'g1'), invalid);
 await assert.rejects(
  plugin.deletePoolGif(G, 'manager', GreetingKind.Welcome, { not: '' } as never),
  invalid,
 );
 assert.equal(calls.deleteMany.length, 0);
});

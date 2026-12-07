import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';
import { ChannelType, PermissionFlagsBits } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import TicketPlugin from '../Plugin.js';

import * as panelPost from './panelPost.js';
import { PanelRefusal, postablePanel } from './panelPost.js';

const G = '1';
const OTHER_G = '2';
const TEXT = '10';
const FORUM = '11';
const GONE = '12';

type StubPanel = {
 id: string;
 guild: string;
 channel: string | null;
 message: string | null;
 embed: null;
 kinds: string[];
};

const panels: Record<string, StubPanel> = {
 text: { id: '1', guild: G, channel: TEXT, message: null, embed: null, kinds: ['k1', 'k2', 'k3'] },
 forum: { id: '2', guild: G, channel: FORUM, message: 'old', embed: null, kinds: ['k1'] },
 fresh: { id: '3', guild: G, channel: FORUM, message: null, embed: null, kinds: ['k1'] },
 noChannel: { id: '4', guild: G, channel: null, message: null, embed: null, kinds: ['k1'] },
 inactive: { id: '5', guild: G, channel: TEXT, message: null, embed: null, kinds: ['k3'] },
 gone: { id: '6', guild: G, channel: GONE, message: null, embed: null, kinds: ['k1'] },
 foreign: { id: '7', guild: OTHER_G, channel: TEXT, message: null, embed: null, kinds: ['k1'] },
};

const systems = [
 { id: 'k1', guild: G, name: 'Support', active: true, panelButtonLabel: null },
 { id: 'k2', guild: G, name: '', active: true, panelButtonLabel: null },
 { id: 'k3', guild: G, name: 'Old', active: false, panelButtonLabel: null },
];

const makePlugin = (opts: { failPost?: boolean } = {}) => {
 const calls = {
  findFirst: [] as unknown[],
  createForumThread: [] as unknown[],
  edit: [] as unknown[],
  update: [] as unknown[],
  errors: [] as string[],
 };

 const ticketPanel = {
  findFirst: async ({ where }: { where: { id: string; guild: string } }) => {
   calls.findFirst.push(where);
   return (
    Object.values(panels).find((panel) => panel.id === where.id && panel.guild === where.guild) ??
    null
   );
  },
  update: async (args: unknown) => {
   calls.update.push(args);
   return {};
  },
 };
 const ticketSetting = {
  findMany: async (args: { where: { id: { in: string[] }; guild: string; active: boolean } }) =>
   systems.filter(
    (row) =>
     args.where.id.in.includes(row.id) &&
     row.guild === args.where.guild &&
     row.active === args.where.active,
   ),
 };

 const channels: Record<string, { id: string; guild_id: string; type: ChannelType }> = {
  [TEXT]: { id: TEXT, guild_id: G, type: ChannelType.GuildText },
  [FORUM]: { id: FORUM, guild_id: G, type: ChannelType.GuildForum },
 };
 const cache = {
  on: () => undefined,
  channels: { get: async (id: string) => channels[id] ?? null },
  guilds: { get: async () => null },
 };

 const hydrator = {
  guildPerms: async (_guildId: string, userId: string) =>
   userId === 'manager' ? PermissionFlagsBits.ManageGuild : 0n,
 };
 const api = {
  guilds: { util: { hydrator } },
  channels: {
   createForumThread: async (channelId: string, body: { name: string }) => {
    calls.createForumThread.push([channelId, body.name]);
    return opts.failPost ? new RequestHandlerError({ guildId: G }, 'refused') : { id: 'thread' };
   },
   edit: async (channelId: string, body: unknown) => {
    calls.edit.push([channelId, body]);
    return {};
   },
  },
 };

 const t = { ...createTranslator(en), base: createTranslator(base) };
 const client = { cache, db: { client: { ticketPanel, ticketSetting } } };
 const plugin = Object.assign(new TicketPlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G,
  getAPI: async () => api,
  t: async () => t,
  nonFatalError: (_error: unknown, context: string) => {
   calls.errors.push(context);
  },
 }) as unknown as TicketPlugin;

 return { plugin, calls };
};

const sent = (calls: ReturnType<typeof makePlugin>['calls']) =>
 calls.createForumThread.length + calls.edit.length + calls.update.length;

test('the plugin methods return what the helpers return', async () => {
 const { plugin } = makePlugin();

 assert.deepEqual(
  await plugin.checkPostTicketPanel(G, 'manager', panels.text.id),
  await panelPost.checkPostTicketPanel.call(plugin, G, 'manager', panels.text.id),
 );
});

test('builds the post card from the active kinds and writes nothing', async () => {
 const { plugin, calls } = makePlugin();

 assert.deepEqual(await plugin.checkPostTicketPanel(G, 'manager', panels.text.id), {
  title: 'Post ticket panel',
  rows: [
   { label: 'Channel', value: TEXT },
   { label: 'Ticket kinds', value: 'Support, Ticket system #k2' },
  ],
  consequences: ['A new panel is posted in that channel.'],
  channels: [TEXT],
 });
 assert.equal(sent(calls), 0);
});

test('says a posted panel is updated and a forum panel is a pinned post', async () => {
 const { plugin, calls } = makePlugin();
 const card = await plugin.checkPostTicketPanel(G, 'manager', panels.forum.id);

 assert.deepEqual(card.consequences, [
  'The posted panel is updated in place.',
  'The panel is posted as a pinned forum post.',
 ]);
 assert.equal(sent(calls), 0);
});

test('refuses a panel of another server before any send', async () => {
 const { plugin, calls } = makePlugin();
 const notFound = refusal(404, 'Unknown row', en.panel.errors.notFound);

 await assert.rejects(plugin.checkPostTicketPanel(G, 'manager', panels.foreign.id), notFound);
 await assert.rejects(plugin.runPostTicketPanel(G, 'manager', panels.foreign.id), notFound);
 assert.deepEqual(calls.findFirst, [
  { id: panels.foreign.id, guild: G },
  { id: panels.foreign.id, guild: G },
 ]);
 assert.equal(sent(calls), 0);
});

test('refuses a panel without a channel or without active kinds', async () => {
 const { plugin, calls } = makePlugin();

 await assert.rejects(
  plugin.runPostTicketPanel(G, 'manager', panels.noChannel.id),
  refusal(409, 'No channel', en.panel.errors.channelRequired),
 );
 await assert.rejects(
  plugin.runPostTicketPanel(G, 'manager', panels.inactive.id),
  refusal(409, 'No active kinds', "None of this panel's ticket kinds is active."),
 );
 await assert.rejects(
  plugin.runPostTicketPanel(G, 'manager', panels.gone.id),
  refusal(404, 'Unknown channel', 'That channel was not found on this server.'),
 );
 assert.equal(sent(calls), 0);
});

test('posts the panel once and stores the message', async () => {
 const { plugin, calls } = makePlugin();
 const result = await plugin.runPostTicketPanel(G, 'manager', panels.fresh.id);

 assert.deepEqual(result, { result: { posted: true, updated: false }, summary: 'Panel posted.' });
 assert.deepEqual(calls.createForumThread, [[FORUM, 'Open a ticket']]);
 assert.deepEqual(calls.update, [{ where: { id: panels.fresh.id }, data: { message: 'thread' } }]);
});

test('a failed post gives 502 and stores nothing', async () => {
 const { plugin, calls } = makePlugin({ failPost: true });

 await assert.rejects(
  plugin.runPostTicketPanel(G, 'manager', panels.fresh.id),
  refusal(502, 'Could not post', en.panel.errors.postFailed),
 );
 assert.equal(calls.createForumThread.length, 1);
 assert.equal(calls.update.length, 0);
});

test('refuses without Manage Server before reading the panel', async () => {
 const { plugin, calls } = makePlugin();
 const denied = refusal(403, 'Missing Manage Server', 'You need the Manage Server permission.');

 await assert.rejects(plugin.checkPostTicketPanel(G, 'viewer', panels.text.id), denied);
 await assert.rejects(plugin.runPostTicketPanel(G, 'viewer', panels.text.id), denied);
 await assert.rejects(
  plugin.runPostTicketPanel(G, 'manager', 'x'),
  refusal(400, 'Invalid request'),
 );
 assert.equal(calls.findFirst.length, 0);
});

test('the post helper loads on its own', () => {
 const url = new URL('./panelPost.js', import.meta.url).href;
 assert.doesNotThrow(() =>
  execFileSync(
   process.execPath,
   ['--input-type=module', '-e', `await import('${url}'); process.exit(0);`],
   { stdio: 'pipe', timeout: 15_000 },
  ),
 );
});

test('a malformed panel id is not found without a query', async () => {
 const { plugin, calls } = makePlugin();

 assert.equal(await postablePanel.call(plugin, G, undefined as never), PanelRefusal.NotFound);
 assert.equal(await postablePanel.call(plugin, G, 'x'), PanelRefusal.NotFound);
 assert.equal(calls.findFirst.length, 0);
});

test('postablePanel names why a panel cannot be posted', async () => {
 const { plugin } = makePlugin();

 assert.equal(await postablePanel.call(plugin, G, panels.foreign.id), PanelRefusal.NotFound);
 assert.equal(await postablePanel.call(plugin, G, panels.noChannel.id), PanelRefusal.NoChannel);
 assert.equal(await postablePanel.call(plugin, G, panels.inactive.id), PanelRefusal.NoKinds);
 assert.deepEqual(await postablePanel.call(plugin, G, panels.text.id), panels.text);
});

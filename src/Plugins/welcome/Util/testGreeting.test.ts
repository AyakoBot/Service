import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PermissionHydrator, RequestHandlerError } from '@ayako/api';
import { PermissionFlagsBits } from 'discord-api-types/v10';

import type { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import { GreetingKind } from '../Classes/Enums.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import WelcomePlugin from '../Plugin.js';

const G = '1';
const CHANNEL = '10';
const ROLE = '20';
const PINGED = '30';
const TESTER = '40';
const VIEWER = '50';

const tester = { id: TESTER, username: 'tester', global_name: null, discriminator: '0' };

const makePlugin = (
 opts: { row?: Record<string, unknown>; user?: object | null; sent?: boolean } = {},
) => {
 const sends: { channel: string; payload: MessagePayload }[] = [];
 const reads: string[] = [];
 const roles = [
  { id: G, permissions: '0' },
  { id: 'manager', permissions: String(PermissionFlagsBits.ManageGuild) },
 ];
 const memberRoles: Record<string, string[]> = { [VIEWER]: [], [TESTER]: ['manager'] };
 const user = opts.user === undefined ? tester : opts.user;

 const cache = {
  on: () => undefined,
  channels: {
   get: async (id: string) =>
    id === CHANNEL ? { id, guild_id: G, permission_overwrites: [] } : null,
  },
  threads: { get: async () => null },
  users: { get: async (id: string) => (id === TESTER ? user : null) },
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
 const api = { botId: 'bot', guilds: { util: { hydrator } } };

 const row = {
  id: G,
  guild: G,
  botToken: null,
  welcomeActive: false,
  welcomeChannel: CHANNEL,
  welcomePingJoin: true,
  welcomePingRoles: [ROLE],
  welcomePingUsers: [PINGED],
  goodbyeActive: true,
  goodbyeChannel: null,
  goodbyePingRoles: [],
  goodbyePingUsers: [],
  ...opts.row,
 };

 const client = {
  cache,
  db: {
   client: {
    welcomeSetting: {
     findUnique: async (args: { where: { id: string } }) => {
      reads.push(args.where.id);
      return args.where.id === G ? row : null;
     },
    },
    welcomeGif: { count: async () => 0 },
   },
  },
  getBaseAPI: () => ({
   users: { get: async () => new RequestHandlerError({ guildId: G }, 'Unknown User') },
  }),
  sendMessageCache: {
   queueMessage: async (channel: string, _guild: string, payload: MessagePayload) => {
    sends.push({ channel, payload });
    return opts.sent === false ? undefined : { id: 'M' };
   },
  },
 };

 const t = { ...createTranslator(en), base: createTranslator(base) };
 const plugin = Object.assign(new WelcomePlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G,
  getAPI: async () => api,
  t: async () => t,
 }) as unknown as WelcomePlugin;

 return { plugin, sends, reads };
};

test('lists the greeting, the channel and every ping on the card', async () => {
 const { plugin, sends } = makePlugin();

 assert.deepEqual(await plugin.checkTestGreeting(G, TESTER, GreetingKind.Welcome), {
  title: 'Test Welcome',
  rows: [
   { label: 'Greeting', value: 'Welcome' },
   { label: 'Channel', value: CHANNEL },
   { label: 'Ping Roles', value: ROLE },
   { label: 'Ping Users', value: PINGED },
  ],
  consequences: [
   en.testGreeting.posted.welcome,
   en.testGreeting.rolesPinged,
   en.testGreeting.usersPinged,
   en.testGreeting.youPinged,
  ],
  channels: [CHANNEL],
 });
 assert.deepEqual(sends, []);
});

test('leaves out the ping lines when nothing is pinged', async () => {
 const { plugin } = makePlugin({
  row: { welcomePingJoin: false, welcomePingRoles: [], welcomePingUsers: [] },
 });
 const card = await plugin.checkTestGreeting(G, TESTER, GreetingKind.Welcome);

 assert.deepEqual(card.rows.map((row) => row.label), ['Greeting', 'Channel']);
 assert.deepEqual(card.consequences, [en.testGreeting.posted.welcome]);
});

test('fits full ping lists into the card limits', async () => {
 const ids = (start: number) =>
  Array.from({ length: 25 }, (_, i) => String(10n ** 19n + BigInt(start + i)));
 const pingRoles = ids(0);
 const pingUsers = ids(100);
 const { plugin } = makePlugin({
  row: { welcomePingRoles: pingRoles, welcomePingUsers: pingUsers },
 });
 const card = await plugin.checkTestGreeting(G, TESTER, GreetingKind.Welcome);
 const listed = (label: string) =>
  card.rows.filter((row) => row.label === label).flatMap((row) => row.value.split(', '));

 assert.deepEqual(listed('Ping Roles'), pingRoles);
 assert.deepEqual(listed('Ping Users'), pingUsers);
 assert.ok(card.title.length <= 200);
 assert.ok(card.rows.length <= 10);
 assert.ok(card.rows.every((row) => row.label.length <= 100 && row.value.length <= 300));
 assert.ok(card.consequences.length <= 10);
 assert.ok(card.consequences.every((line) => line.length <= 300));
});

test('refuses a goodbye without a channel while welcome works', async () => {
 const { plugin, sends } = makePlugin();
 const noChannel = refusal(409, 'No channel', en.testGreeting.noChannel);

 await assert.rejects(plugin.checkTestGreeting(G, TESTER, GreetingKind.Goodbye), noChannel);
 await assert.rejects(plugin.runTestGreeting(G, TESTER, GreetingKind.Goodbye), noChannel);
 const card = await plugin.checkTestGreeting(G, TESTER, GreetingKind.Welcome);
 assert.equal(card.title, 'Test Welcome');
 assert.deepEqual(sends, []);
});

test('sends the greeting once as the fetched tester, even while it is off', async () => {
 const { plugin, sends } = makePlugin();

 assert.deepEqual(await plugin.runTestGreeting(G, TESTER, GreetingKind.Welcome), {
  result: { sent: true },
  summary: en.settings.test.sent,
 });
 assert.equal(sends.length, 1);
 assert.equal(sends[0].channel, CHANNEL);

 const body = sends[0].payload.getAPIPayload();
 assert.equal(body.content, `<@${TESTER}>\n<@&${ROLE}>\n<@${PINGED}>`);
 assert.deepEqual(body.allowed_mentions?.users, [TESTER, PINGED]);
 assert.deepEqual(body.allowed_mentions?.roles, [ROLE]);
});

test('reports a greeting that was not sent', async () => {
 const failed = refusal(502, 'Could not post', en.testGreeting.failed);
 const unsent = makePlugin({ sent: false });
 await assert.rejects(unsent.plugin.runTestGreeting(G, TESTER, GreetingKind.Welcome), failed);
 assert.equal(unsent.sends.length, 1);

 const bot = makePlugin({ user: { ...tester, bot: true } });
 await assert.rejects(bot.plugin.runTestGreeting(G, TESTER, GreetingKind.Welcome), failed);
 assert.deepEqual(bot.sends, []);
});

test('asks to try again when the tester cannot be fetched', async () => {
 const { plugin, sends } = makePlugin({ user: null });

 await assert.rejects(
  plugin.runTestGreeting(G, TESTER, GreetingKind.Welcome),
  refusal(422, 'Try again', base.t.refusals.tryAgain),
 );
 assert.deepEqual(sends, []);
});

test('refuses a channel that no longer exists', async () => {
 const { plugin, sends } = makePlugin({ row: { welcomeChannel: '99' } });
 const gone = refusal(404, 'Unknown channel', base.t.refusals.unknownChannel);

 await assert.rejects(plugin.checkTestGreeting(G, TESTER, GreetingKind.Welcome), gone);
 await assert.rejects(plugin.runTestGreeting(G, TESTER, GreetingKind.Welcome), gone);
 assert.deepEqual(sends, []);
});

test('refuses without Manage Server and for an unknown kind', async () => {
 const { plugin, sends, reads } = makePlugin();
 const denied = refusal(403, 'Missing Manage Server', base.t.refusals.missingManageServer);
 const invalid = refusal(400, 'Invalid request');
 const kind = 'other' as GreetingKind;

 await assert.rejects(plugin.checkTestGreeting(G, VIEWER, GreetingKind.Welcome), denied);
 await assert.rejects(plugin.runTestGreeting(G, VIEWER, GreetingKind.Welcome), denied);
 await assert.rejects(plugin.checkTestGreeting(G, TESTER, kind), invalid);
 await assert.rejects(plugin.runTestGreeting(G, TESTER, kind), invalid);
 assert.deepEqual(sends, []);
 assert.deepEqual(reads, []);
});

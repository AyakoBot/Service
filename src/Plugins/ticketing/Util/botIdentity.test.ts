import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TicketState } from '@ayako/database';
import { SatelliteChannel } from '@ayako/utility';
import { PermissionFlagsBits } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import TicketPlugin from '../Plugin.js';

import * as botIdentity from './botIdentity.js';

const G = '1';
const OTHER_G = '2';
const SYSTEM = '100';
const BOT = '123456789012345678';
const TOKEN = `${Buffer.from(BOT).toString('base64')}.abc.def`;
const BROKEN = 'enc:v1:aaaa:bbbb:cccc';

const makePlugin = (
 opts: { botToken?: string | null; stranded?: number; name?: string; guild?: string } = {},
) => {
 const calls = {
  findFirst: [] as unknown[],
  count: [] as unknown[],
  updateMany: [] as unknown[],
  publish: [] as unknown[],
  errors: [] as string[],
 };
 const row = {
  id: SYSTEM,
  guild: opts.guild ?? G,
  name: opts.name ?? '',
  botToken: opts.botToken === undefined ? TOKEN : opts.botToken,
 };

 const ticketSetting = {
  findFirst: async (args: { where: { id: string; guild: string } }) => {
   calls.findFirst.push(args.where);
   return args.where.id === row.id && args.where.guild === row.guild ? row : null;
  },
  updateMany: async (args: unknown) => {
   calls.updateMany.push(args);
   return { count: 1 };
  },
 };
 const ticket = {
  count: async (args: unknown) => {
   calls.count.push(args);
   return opts.stranded ?? 0;
  },
 };
 const cache = {
  on: () => undefined,
  cachePub: {
   publish: async (channel: string, message: string) => {
    calls.publish.push([channel, message]);
    return 1;
   },
  },
 };

 const hydrator = {
  guildPerms: async (_guildId: string, userId: string) =>
   userId === 'manager' ? PermissionFlagsBits.ManageGuild : 0n,
 };
 const t = { ...createTranslator(en), base: createTranslator(base) };
 const client = { cache, db: { client: { ticketSetting, ticket } } };
 const plugin = Object.assign(new TicketPlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G,
  getAPI: async () => ({ guilds: { util: { hydrator } } }),
  t: async () => t,
  nonFatalError: (_error: unknown, context: string) => {
   calls.errors.push(context);
  },
 }) as unknown as TicketPlugin;

 return { plugin, calls };
};

const unknownRow = refusal(404, 'Unknown row', 'That entry was not found on this server.');

test('the plugin methods return what the helpers return', async () => {
 const { plugin } = makePlugin({ stranded: 1 });

 assert.deepEqual(
  await plugin.botInviteLink(G, 'manager', SYSTEM),
  await botIdentity.botInviteLink.call(plugin, G, 'manager', SYSTEM),
 );
 assert.deepEqual(
  await plugin.checkClearBotToken(G, 'manager', SYSTEM),
  await botIdentity.checkClearBotToken.call(plugin, G, 'manager', SYSTEM),
 );
});

test('builds the invite link from the system token', async () => {
 const { plugin } = makePlugin();
 const { url } = await plugin.botInviteLink(G, 'manager', SYSTEM);

 assert.equal(
  url,
  `https://discord.com/oauth2/authorize?client_id=${BOT}&permissions=${plugin.customBotPerms.toString()}&scope=bot+applications.commands`,
 );
});

test('refuses a system of another server', async () => {
 const { plugin, calls } = makePlugin({ guild: OTHER_G });

 await assert.rejects(plugin.botInviteLink(G, 'manager', SYSTEM), unknownRow);
 await assert.rejects(plugin.checkClearBotToken(G, 'manager', SYSTEM), unknownRow);
 await assert.rejects(plugin.runClearBotToken(G, 'manager', SYSTEM), unknownRow);
 assert.deepEqual(calls.findFirst, [
  { id: SYSTEM, guild: G },
  { id: SYSTEM, guild: G },
  { id: SYSTEM, guild: G },
 ]);
 assert.equal(calls.updateMany.length + calls.count.length, 0);
});

test('refuses a system without a custom bot', async () => {
 const { plugin, calls } = makePlugin({ botToken: null });

 await assert.rejects(
  plugin.botInviteLink(G, 'manager', SYSTEM),
  refusal(409, 'No bot token', 'Add a custom bot token first.'),
 );
 const noBot = refusal(409, 'No bot token', 'This system has no custom bot.');
 await assert.rejects(plugin.checkClearBotToken(G, 'manager', SYSTEM), noBot);
 await assert.rejects(plugin.runClearBotToken(G, 'manager', SYSTEM), noBot);
 assert.equal(calls.updateMany.length + calls.publish.length, 0);
});

test('refuses an invite for a token that cannot be decrypted and logs once', async () => {
 const { plugin, calls } = makePlugin({ botToken: BROKEN });

 await assert.rejects(
  plugin.botInviteLink(G, 'manager', SYSTEM),
  refusal(422, 'Invalid bot token', 'That bot token was rejected. Check the token and try again.'),
 );
 assert.deepEqual(calls.errors, ['Ticketing inviteBot botId']);
});

test('the clear check counts stranded DM tickets and writes nothing', async () => {
 const { plugin, calls } = makePlugin({ stranded: 2, name: 'Support' });
 const card = await plugin.checkClearBotToken(G, 'manager', SYSTEM);

 assert.deepEqual(card, {
  title: 'Clear the bot token',
  rows: [
   { label: 'System', value: 'Support' },
   { label: 'Open DM tickets', value: '2' },
  ],
  consequences: [
   'The system runs under the default bot.',
   '2 open DM ticket(s) become unreachable. Their users can close them by messaging the new bot.',
  ],
  channels: [],
 });
 assert.deepEqual(calls.count, [
  {
   where: {
    settingsId: SYSTEM,
    dm: { not: null },
    state: { in: [TicketState.opened, TicketState.claimed] },
   },
  },
 ]);
 assert.equal(calls.updateMany.length + calls.publish.length, 0);
});

test('names an unnamed system by id and skips the stranded line at zero', async () => {
 const { plugin } = makePlugin();
 const card = await plugin.checkClearBotToken(G, 'manager', SYSTEM);

 assert.deepEqual(card.rows[0], { label: 'System', value: `#${SYSTEM}` });
 assert.deepEqual(card.consequences, ['The system runs under the default bot.']);
});

test('clearing writes once scoped to the server and reconciles the satellites', async () => {
 const { plugin, calls } = makePlugin({ stranded: 2 });
 const result = await plugin.runClearBotToken(G, 'manager', SYSTEM);

 assert.deepEqual(result, {
  result: { cleared: true, stranded: 2 },
  summary: 'Custom bot token removed. This system now runs under the default bot.',
 });
 assert.deepEqual(calls.updateMany, [
  { where: { id: SYSTEM, guild: G }, data: { botToken: null } },
 ]);
 assert.deepEqual(calls.publish, [[SatelliteChannel.Reconcile, '']]);
});

test('a token that cannot be decrypted clears the same way', async () => {
 const { plugin, calls } = makePlugin({ botToken: BROKEN });
 await plugin.runClearBotToken(G, 'manager', SYSTEM);

 assert.deepEqual(calls.updateMany, [
  { where: { id: SYSTEM, guild: G }, data: { botToken: null } },
 ]);
 assert.equal(calls.publish.length, 1);
 assert.deepEqual(calls.errors, []);
});

test('refuses without Manage Server before reading the system', async () => {
 const { plugin, calls } = makePlugin();
 const denied = refusal(403, 'Missing Manage Server', 'You need the Manage Server permission.');

 await assert.rejects(plugin.botInviteLink(G, 'viewer', SYSTEM), denied);
 await assert.rejects(plugin.checkClearBotToken(G, 'viewer', SYSTEM), denied);
 await assert.rejects(plugin.runClearBotToken(G, 'viewer', SYSTEM), denied);
 assert.equal(calls.findFirst.length, 0);
});

test('a malformed id finds no system without a query', async () => {
 const { plugin, calls } = makePlugin();

 assert.equal(await botIdentity.ticketSystemOf.call(plugin, G, undefined as never), null);
 assert.equal(await botIdentity.ticketSystemOf.call(plugin, G, 'abc'), null);
 assert.equal(calls.findFirst.length, 0);
});

test('rejects a malformed system id', async () => {
 const { plugin, calls } = makePlugin();
 const invalid = refusal(400, 'Invalid request');

 await assert.rejects(plugin.botInviteLink(G, 'manager', 'abc'), invalid);
 await assert.rejects(plugin.checkClearBotToken(G, 'manager', { id: 1 } as never), invalid);
 assert.equal(calls.findFirst.length, 0);
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PermissionHydrator, RequestHandlerError } from '@ayako/api';
import type { VerificationSetting } from '@ayako/database';
import {
 ApplicationCommandOptionType,
 ApplicationCommandType,
 PermissionFlagsBits,
 type APIChatInputApplicationCommandInteraction,
 type APIMessageComponentInteraction,
} from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import VerificationPlugin from '../Plugin.js';

import Verification from './Verification.js';

const settings = {
 id: 'G',
 guild: 'G',
 active: true,
 logChannel: 'LOG',
 pendingRole: 'P',
 verifiedRole: 'V',
 botToken: 'CIPHER',
} as unknown as VerificationSetting;

const t = {
 log: {
  finished: () => 'finished',
  bypassed: () => 'Verification Bypassed',
  bypass: ({ user, executor }: { user: string; executor: string }) => `${user} by ${executor}`,
 },
 bypass: {
  success: ({ user }: { user: string }) => `ok ${user}`,
  memberNotFound: () => 'not found',
  alreadyVerified: ({ user }: { user: string }) => `already ${user}`,
  rolesFailed: ({ user, error }: { user: string; error: string }) => `failed ${user}: ${error}`,
 },
};

const stub = ({ failAdd = false } = {}) => {
 const calls: string[] = [];
 const replies: string[] = [];
 const posts: Array<{ channel: string; via: string }> = [];

 const api = {
  botId: 'CUSTOM',
  guilds: {
   removeRoleFromMember: async (_g: string, user: string, role: string) => {
    calls.push(`remove ${role} ${user}`);
    return undefined;
   },
   addRoleToMember: async (_g: string, user: string, role: string) => {
    calls.push(`add ${role} ${user}`);
    return failAdd ? new RequestHandlerError({ guildId: 'G' }, 'Missing Permissions') : undefined;
   },
  },
  channels: {
   createMessage: async (channel: string) => {
    posts.push({ channel, via: 'CUSTOM' });
    return { id: 'M' };
   },
  },
 };

 const plugin = {
  name: 'Verification',
  t: async () => t,
  nonFatalError: () => undefined,
  kicks: {
   disarm: async (_g: string, user: string) => {
    calls.push(`disarm ${user}`);
   },
  },
  getAPI: async (_guild: string, token?: string | null) => {
   calls.push(`api ${token}`);
   return api;
  },
  client: {
   getBaseAPI: () => ({
    interactions: {
     reply: async (_id: string, _token: string, body: { content: string }) => {
      replies.push(body.content);
     },
    },
   }),
  },
 } as unknown as VerificationPlugin;

 return { verification: new Verification(plugin, settings), calls, replies, posts };
};

const command = (memberRoles: string[] | null) =>
 ({
  id: 'I',
  token: 'T',
  guild_id: 'G',
  member: { user: { id: 'ADMIN' }, roles: [] },
  data: {
   type: ApplicationCommandType.ChatInput,
   name: 'bypass',
   options: [{ name: 'user', type: ApplicationCommandOptionType.User, value: 'U' }],
   resolved: memberRoles ? { members: { U: { roles: memberRoles } } } : {},
  },
 }) as unknown as APIChatInputApplicationCommandInteraction;

describe('Verification.bypass', () => {
 it('answers member not found when the user is not in the server', async () => {
  const { verification, calls, replies } = stub();

  await verification.bypass(command(null));

  assert.deepEqual(replies, ['not found']);
  assert.deepEqual(calls, []);
 });

 it('disarms the kick, swaps the roles through the override bot, logs and confirms', async () => {
  const { verification, calls, replies, posts } = stub();

  await verification.bypass(command(['P']));

  assert.deepEqual(calls, ['api CIPHER', 'remove P U', 'api CIPHER', 'add V U', 'disarm U', 'api CIPHER']);
  assert.deepEqual(posts, [{ channel: 'LOG', via: 'CUSTOM' }]);
  assert.deepEqual(replies, ['ok U']);
 });

 it('reports a failed role change to the admin and does not log a bypass', async () => {
  const { verification, calls, replies, posts } = stub({ failAdd: true });

  await verification.bypass(command(['P']));

  assert.deepEqual(replies, ['failed U: Missing Permissions']);
  assert.deepEqual(posts, []);
  assert.ok(!calls.includes('disarm U'));
 });

 it('says the member is already verified without touching roles or the log', async () => {
  const { verification, calls, replies, posts } = stub();

  await verification.bypass(command(['V']));

  assert.deepEqual(replies, ['already U']);
  assert.deepEqual(calls, []);
  assert.deepEqual(posts, []);
 });
});

const G = '1';
const CHANNEL = '10';
const tr = { ...createTranslator(en), base: createTranslator(base) };

const makePlugin = (opts: { row?: Partial<VerificationSetting> | null; fail?: boolean } = {}) => {
 const calls = {
  findFirst: [] as unknown[],
  update: [] as unknown[],
  createMessage: [] as Array<{ channel: string; via: string }>,
  replies: [] as string[],
 };
 const roles = [
  { id: G, permissions: '0' },
  { id: 'manager', permissions: String(PermissionFlagsBits.ManageGuild) },
 ];
 const memberRoles: Record<string, string[]> = { viewer: [], manager: ['manager'] };

 const cache = {
  on: () => undefined,
  channels: {
   get: async (id: string) =>
    id === CHANNEL ? { id, guild_id: G, permission_overwrites: [] } : null,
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

 const apiFor = (via: string) => ({
  botId: via,
  guilds: { util: { hydrator } },
  channels: {
   createMessage: async (channel: string) => {
    calls.createMessage.push({ channel, via });
    return opts.fail ? new RequestHandlerError({ guildId: G }, 'Missing Access') : { id: 'M' };
   },
  },
 });

 const row =
  opts.row === null
   ? null
   : ({
      id: 'S',
      guild: G,
      active: false,
      channel: CHANNEL,
      botToken: 'CIPHER',
      ...opts.row,
     } as VerificationSetting);

 const verificationSetting = {
  findFirst: async (args: { where: { guild: string } }) => {
   calls.findFirst.push(args.where);
   return args.where.guild === G ? row : null;
  },
  update: async (args: unknown) => {
   calls.update.push(args);
   return row;
  },
 };

 const client = {
  cache,
  db: { client: { verificationSetting } },
  getBaseAPI: () => ({
   interactions: {
    reply: async (_id: string, _token: string, body: { content: string }) => {
     calls.replies.push(body.content);
    },
   },
  }),
 };

 const plugin = Object.assign(new VerificationPlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G,
  getAPI: async (_guild: string, token?: string | null) =>
   apiFor(token ? `custom ${token}` : 'main'),
  t: async () => tr,
 }) as unknown as VerificationPlugin;

 return { plugin, calls, row };
};

describe('verification panel from the dashboard', () => {
 it('builds the card without sending or writing', async () => {
  const { plugin, calls } = makePlugin();

  assert.deepEqual(await plugin.checkPostPanel(G, 'manager'), {
   title: 'Post verification panel',
   rows: [{ label: 'Channel', value: CHANNEL }],
   consequences: ['A new verification panel is posted in that channel.'],
   channels: [CHANNEL],
  });
  assert.deepEqual(calls.createMessage, []);
  assert.deepEqual(calls.update, []);
 });

 it('posts once through the custom bot and stores the message', async () => {
  const { plugin, calls } = makePlugin();

  assert.deepEqual(await plugin.runPostPanel(G, 'manager'), {
   result: { posted: true },
   summary: 'Verification panel posted.',
  });
  assert.deepEqual(calls.createMessage, [{ channel: CHANNEL, via: 'custom CIPHER' }]);
  assert.deepEqual(calls.update, [{ where: { id: 'S' }, data: { panelMessage: 'M' } }]);
 });

 it('reports a failed send and stores nothing', async () => {
  const { plugin, calls } = makePlugin({ fail: true });

  await assert.rejects(
   plugin.runPostPanel(G, 'manager'),
   refusal(502, 'Could not post', en.errors.panelFailed),
  );
  assert.equal(calls.createMessage.length, 1);
  assert.deepEqual(calls.update, []);
 });

 it('refuses a row without a channel', async () => {
  const { plugin, calls } = makePlugin({ row: { channel: null } });
  const noChannel = refusal(409, 'No channel', en.errors.noChannel);

  await assert.rejects(plugin.checkPostPanel(G, 'manager'), noChannel);
  await assert.rejects(plugin.runPostPanel(G, 'manager'), noChannel);
  assert.deepEqual(calls.createMessage, []);
 });

 it('asks for a start channel when the server has no verification row', async () => {
  const { plugin } = makePlugin({ row: null });

  await assert.rejects(
   plugin.checkPostPanel(G, 'manager'),
   refusal(409, 'No channel', en.errors.noChannel),
  );
 });

 it('posts through the usual bot when the row has no custom bot', async () => {
  const { plugin, calls } = makePlugin({ row: { botToken: null } });

  await plugin.runPostPanel(G, 'manager');

  assert.deepEqual(calls.createMessage, [{ channel: CHANNEL, via: 'main' }]);
 });

 it('refuses a channel that no longer exists', async () => {
  const { plugin, calls } = makePlugin({ row: { channel: '99' } });
  const gone = refusal(404, 'Unknown channel', base.t.refusals.unknownChannel);

  await assert.rejects(plugin.checkPostPanel(G, 'manager'), gone);
  await assert.rejects(plugin.runPostPanel(G, 'manager'), gone);
  assert.deepEqual(calls.createMessage, []);
 });

 it('refuses without Manage Server before reading the row', async () => {
  const { plugin, calls } = makePlugin();
  const denied = refusal(403, 'Missing Manage Server', base.t.refusals.missingManageServer);

  await assert.rejects(plugin.checkPostPanel(G, 'viewer'), denied);
  await assert.rejects(plugin.runPostPanel(G, 'viewer'), denied);
  assert.deepEqual(calls.findFirst, []);
 });
});

describe('Verification.postPanel', () => {
 const press = { id: 'I', token: 'T', guild_id: G } as unknown as APIMessageComponentInteraction;

 it('confirms a posted panel', async () => {
  const { plugin, calls, row } = makePlugin();

  await new Verification(plugin, row as VerificationSetting).postPanel(press);

  assert.deepEqual(calls.replies, [en.panelPosted]);
  assert.deepEqual(calls.createMessage, [{ channel: CHANNEL, via: 'custom CIPHER' }]);
 });

 it('asks for a start channel first', async () => {
  const { plugin, calls, row } = makePlugin({ row: { channel: null } });

  await new Verification(plugin, row as VerificationSetting).postPanel(press);

  assert.deepEqual(calls.replies, [en.errors.noChannel]);
  assert.deepEqual(calls.createMessage, []);
 });

 it('reports a failed send', async () => {
  const { plugin, calls, row } = makePlugin({ fail: true });

  await new Verification(plugin, row as VerificationSetting).postPanel(press);

  assert.deepEqual(calls.replies, [en.errors.panelFailed]);
  assert.deepEqual(calls.update, []);
 });
});

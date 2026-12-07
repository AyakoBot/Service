import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PermissionHydrator } from '@ayako/api';
import { OverwriteType, PermissionFlagsBits } from 'discord-api-types/v10';

import { refusal } from './bridgeRefusal.js';
import { assertChannelAccess, assertDashboardAccess, type Permission } from './dashboardAccess.js';

const G = '1';
const OTHER_G = '2';
const CHANNEL = '10';
const THREAD = '11';
const HIDDEN = '12';
const FOREIGN = '20';

const { ViewChannel, ReadMessageHistory, ManageGuild, Administrator } = PermissionFlagsBits;
const READ: Permission[] = ['ViewChannel', 'ReadMessageHistory'];

const makePlugin = (opts: { live?: boolean; botRoles?: string[] } = {}) => {
 const fetched: string[] = [];
 const role = (id: string, permissions: bigint) => ({ id, permissions: String(permissions) });
 const roles = [
  role(G, ViewChannel | ReadMessageHistory),
  role('manager', ManageGuild),
  role('admin', Administrator),
 ];
 const memberRoles: Record<string, string[]> = {
  owner: [],
  viewer: [],
  manager: ['manager'],
  admin: ['admin'],
  bot: opts.botRoles ?? [],
 };
 const fetchable: Record<string, string[]> = { late: ['manager'], bot: [] };
 const channels: Record<string, Record<string, unknown>> = {
  [CHANNEL]: { id: CHANNEL, guild_id: G, permission_overwrites: [] },
  [HIDDEN]: {
   id: HIDDEN,
   guild_id: G,
   permission_overwrites: [
    { id: G, type: OverwriteType.Role, allow: '0', deny: String(ReadMessageHistory) },
   ],
  },
  [FOREIGN]: { id: FOREIGN, guild_id: OTHER_G, permission_overwrites: [] },
 };
 const threads: Record<string, Record<string, unknown>> = {
  [THREAD]: { id: THREAD, guild_id: G, parent_id: CHANNEL },
 };

 const cache = {
  channels: { get: async (id: string) => channels[id] ?? null },
  threads: { get: async (id: string) => threads[id] ?? null },
  guilds: { get: async (id: string) => (id === G ? { id: G, owner_id: 'owner' } : null) },
  roles: { getAll: async (id: string) => (id === G ? roles : []) },
  members: {
   get: async (guildId: string, userId: string) =>
    guildId === G && memberRoles[userId]
     ? { user_id: userId, roles: memberRoles[userId], communication_disabled_until: null }
     : null,
   set: (member: { user: { id: string }; roles: string[] }) =>
    new Promise<boolean>((resolve) => {
     setTimeout(() => {
      memberRoles[member.user.id] = member.roles;
      resolve(true);
     }, 10);
    }),
  },
 };

 const refuse = async () => {
  throw new Error('Unknown');
 };
 const hydrator = new PermissionHydrator(cache as never, {} as never);
 hydrator.guilds = {
  getMember: async (_guildId: string, userId: string) => {
   fetched.push(userId);
   const own = fetchable[userId];
   if (!own) throw new Error('Unknown Member');
   return { user: { id: userId }, roles: own };
  },
  get: refuse,
  getRoles: refuse,
 } as never;
 hydrator.channels = { get: refuse } as never;

 const api = { botId: 'bot', guilds: { util: { hydrator } } };
 const plugin = {
  client: { cache },
  isLiveFor: (guildId: string) => opts.live !== false && guildId === G,
  getAPI: async () => api,
 } as never;

 return { plugin, fetched, memberRoles };
};

test('refuses a plugin that is not live for the guild', async () => {
 const { plugin } = makePlugin({ live: false });
 await assert.rejects(
  assertDashboardAccess.call(plugin, G, 'manager'),
  refusal(404, 'Unknown setting', 'This feature is not available on this server.'),
 );
});

test('refuses a member without Manage Server', async () => {
 const { plugin } = makePlugin();
 await assert.rejects(
  assertDashboardAccess.call(plugin, G, 'viewer'),
  refusal(403, 'Missing Manage Server', 'You need the Manage Server permission.'),
 );
});

test('asks for a retry when the member cannot be resolved', async () => {
 const { plugin } = makePlugin();
 const retry = refusal(422, 'Try again', 'This could not be checked. Try again later.');
 await assert.rejects(assertDashboardAccess.call(plugin, G, 'stranger'), retry);
 await assert.rejects(assertChannelAccess.call(plugin, G, 'stranger', CHANNEL, READ), retry);
});

test('accepts Manage Server, Administrator and the owner', async () => {
 const { plugin } = makePlugin();
 await assertDashboardAccess.call(plugin, G, 'manager');
 await assertDashboardAccess.call(plugin, G, 'admin');
 await assertDashboardAccess.call(plugin, G, 'owner');
});

test('waits for the cache write of a fetched member before judging', async () => {
 const { plugin, fetched } = makePlugin();
 await assertDashboardAccess.call(plugin, G, 'late');
 assert.deepEqual(fetched, ['late']);

 const cold = makePlugin();
 delete cold.memberRoles.bot;
 await assertChannelAccess.call(cold.plugin, G, 'viewer', CHANNEL, READ);
 assert.deepEqual(cold.fetched, ['bot']);
});

test('refuses unknown and foreign channels and threads', async () => {
 const { plugin } = makePlugin();
 await Promise.all(
  ['99', FOREIGN, THREAD].map((id) =>
   assert.rejects(
    assertChannelAccess.call(plugin, G, 'admin', id, READ),
    refusal(404, 'Unknown channel', 'That channel was not found on this server.'),
   ),
  ),
 );
});

test('refuses when the user or the bot lacks a permission', async () => {
 const missing = refusal(403, 'Missing access', 'You or the bot cannot access that channel.');
 await assert.rejects(
  assertChannelAccess.call(makePlugin().plugin, G, 'admin', HIDDEN, READ),
  missing,
 );
 await assert.rejects(
  assertChannelAccess.call(
   makePlugin({ botRoles: ['admin'] }).plugin,
   G,
   'viewer',
   HIDDEN,
   READ,
  ),
  missing,
 );
 const { plugin } = makePlugin({ botRoles: ['admin'] });
 await assertChannelAccess.call(plugin, G, 'admin', HIDDEN, READ);
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RequestHandlerError } from '@ayako/api';
import type { VerificationSetting } from '@ayako/database';
import {
 ApplicationCommandOptionType,
 ApplicationCommandType,
 type APIChatInputApplicationCommandInteraction,
} from 'discord-api-types/v10';

import type VerificationPlugin from '../Plugin.js';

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

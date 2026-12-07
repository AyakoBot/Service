import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
 ApplicationCommandOptionType,
 ApplicationCommandType,
 InteractionType,
} from 'discord-api-types/v10';

import type EconomyPlugin from '../../Plugin.js';

import interactionCreate from './index.js';

type Settings = { active: boolean; leaderboardPublic: boolean };

const stubPlugin = (settings: Settings) => {
 const calls = { deferred: 0, contents: [] as string[] };
 const api = {
  interactions: {
   defer: async () => {
    calls.deferred += 1;
   },
  },
  webhooks: {
   editMessage: async (_app: string, _token: string, _id: string, body: { content: string }) => {
    calls.contents.push(body.content);
   },
  },
 };
 const plugin = {
  name: 'economy',
  getAPI: async () => api,
  t: async () => ({
   errors: { inactive: () => 'inactive' },
   board: { private: () => 'private', empty: () => 'empty' },
  }),
  bank: { settings: async () => settings, top: async () => [] },
  symbolOf: () => '',
 } as unknown as EconomyPlugin;

 return { plugin, calls };
};

const leaderboardCmd = (sub: string) =>
 ({
  id: 'i',
  token: 't',
  application_id: 'a',
  guild_id: 'g',
  type: InteractionType.ApplicationCommand,
  member: { user: { id: 'u' } },
  data: {
   type: ApplicationCommandType.ChatInput,
   name: 'leaderboard',
   options: [{ type: ApplicationCommandOptionType.Subcommand, name: sub, options: [] }],
  },
 }) as unknown as Parameters<typeof interactionCreate>[0];

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('economy /leaderboard routing', () => {
 it('leaves other plugins leaderboard subcommands untouched', async () => {
  const { plugin, calls } = stubPlugin({ active: true, leaderboardPublic: true });

  await interactionCreate.call(plugin, leaderboardCmd('nitro'));

  assert.equal(calls.deferred, 0);
 });

 it('refuses when the leaderboard is not public', async () => {
  const { plugin, calls } = stubPlugin({ active: true, leaderboardPublic: false });

  await interactionCreate.call(plugin, leaderboardCmd('economy'));
  await settle();

  assert.deepEqual(calls.contents, ['private']);
 });

 it('refuses while the economy is inactive', async () => {
  const { plugin, calls } = stubPlugin({ active: false, leaderboardPublic: true });

  await interactionCreate.call(plugin, leaderboardCmd('economy'));
  await settle();

  assert.deepEqual(calls.contents, ['inactive']);
 });

 it('shows the board when public and active', async () => {
  const { plugin, calls } = stubPlugin({ active: true, leaderboardPublic: true });

  await interactionCreate.call(plugin, leaderboardCmd('economy'));
  await settle();

  assert.deepEqual(calls.contents, ['empty']);
 });
});

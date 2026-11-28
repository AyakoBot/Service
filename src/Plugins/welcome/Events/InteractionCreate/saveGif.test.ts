import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
 ApplicationCommandType,
 type APIApplicationCommandInteraction,
} from 'discord-api-types/v10';

import { GreetingKind } from '../../Classes/Enums.js';
import type WelcomePlugin from '../../Plugin.js';

import saveGif from './saveGif.js';

test('leaves the permission decision to Discord for members without Manage Server', async () => {
 const replies: unknown[] = [];
 const plugin = {
  name: 'Welcome',
  t: async () => ({ errors: { manageGuildRequired: () => 'denied' } }),
  client: {
   getBaseAPI: () => ({
    interactions: { reply: async (...args: unknown[]) => replies.push(args) },
   }),
  },
 } as unknown as WelcomePlugin;

 const cmd = {
  id: '1',
  token: 'token',
  guild_id: '2',
  member: { permissions: '0' },
  data: { type: ApplicationCommandType.Message, target_id: '3', resolved: { messages: {} } },
 } as unknown as APIApplicationCommandInteraction;

 await saveGif.call(plugin, cmd, GreetingKind.Welcome);

 assert.deepEqual(replies, []);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { APIUser } from 'discord-api-types/v10';

import { GreetingKind } from '../Classes/Enums.js';
import type WelcomePlugin from '../Plugin.js';

import sendGreeting from './sendWelcome.js';

test('sendGreeting ignores bots without reading the settings', async () => {
 let reads = 0;
 const findUnique = async () => {
  reads += 1;
  return null;
 };
 const plugin = {
  client: { db: { client: { welcomeSetting: { findUnique } } } },
 } as unknown as WelcomePlugin;
 const bot = { id: '1', bot: true } as APIUser;

 assert.equal(await sendGreeting.call(plugin, GreetingKind.Welcome, 'g1', bot), false);
 assert.equal(await sendGreeting.call(plugin, GreetingKind.Goodbye, 'g1', bot), false);
 assert.equal(reads, 0);
});

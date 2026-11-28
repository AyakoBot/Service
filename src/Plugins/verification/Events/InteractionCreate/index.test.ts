import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
 ApplicationCommandType,
 InteractionType,
 type APIInteraction,
} from 'discord-api-types/v10';

import type VerificationPlugin from '../../Plugin.js';

import interactionCreate from './index.js';

const stub = (row: Record<string, unknown> | null = null) => {
 const replies: string[] = [];
 const plugin = {
  name: 'Verification',
  t: async () => ({
   errors: { notEnabled: () => 'off' },
   base: { errors: { unknownError: () => 'unknown' } },
  }),
  nonFatalError: () => undefined,
  client: {
   db: { client: { verificationSetting: { findFirst: async () => row } } },
   getBaseAPI: () => ({
    interactions: {
     reply: async (_id: string, _token: string, body: { content: string }) => {
      replies.push(body.content);
     },
    },
   }),
  },
 } as unknown as VerificationPlugin;

 return { plugin, replies };
};

const slash = (name: string) =>
 ({
  id: 'I',
  token: 'T',
  type: InteractionType.ApplicationCommand,
  guild_id: 'G',
  member: { user: { id: 'U' }, roles: [] },
  data: { type: ApplicationCommandType.ChatInput, name, options: [] },
 }) as unknown as APIInteraction;

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('verification interaction router', () => {
 it('answers /bypass with not enabled while verification is off', async () => {
  const { plugin, replies } = stub();

  await interactionCreate.call(plugin, slash('bypass'));
  await settle();

  assert.deepEqual(replies, ['off']);
 });

 it('tells the admin when /bypass fails unexpectedly', async () => {
  const { plugin, replies } = stub({ id: 'G', guild: 'G', active: true });

  await interactionCreate.call(plugin, slash('bypass'));
  await settle();
  await settle();

  assert.deepEqual(replies, ['unknown']);
 });

 it('ignores other slash commands', async () => {
  const { plugin, replies } = stub();

  await interactionCreate.call(plugin, slash('giveaway'));
  await settle();

  assert.deepEqual(replies, []);
 });
});

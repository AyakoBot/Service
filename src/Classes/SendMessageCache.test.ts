import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { API as CustomAPI } from '@ayako/api';
import type { CreateMessageOptions } from '@discordjs/core';
import { ComponentType, MessageFlags } from 'discord-api-types/v10';

import ScheduleFake, { settle } from '../Util/scheduleFake.js';

import { MessagePayload } from './abstracts/MessagePayload.js';
import type Client from './Client.js';
import SendMessageCache from './SendMessageCache.js';

const recordingAPI = () => {
 const calls: CreateMessageOptions[] = [];
 const api = {
  channels: {
   createMessage: async (_channelId: string, options: CreateMessageOptions) => {
    calls.push(options);
    return { id: String(calls.length) };
   },
  },
  listenerCount: () => 0,
  emit: () => undefined,
 } as unknown as CustomAPI;
 return { calls, api };
};

const clientFor = (api: CustomAPI, db: ScheduleFake | null, apiToR = (m: unknown) => m) =>
 ({
  getAPI: async () => api,
  cache: { scheduleDb: db, on: db ? db.on.bind(db) : () => undefined, messages: { apiToR } },
 }) as unknown as typeof Client.prototype;

const embed = (client: typeof Client.prototype, description: string) =>
 new MessagePayload(client, { origin: 'test', reason: 'test' }).setEmbeds([{ description }]);

test('a CV2 payload never merges into an open embed window', async () => {
 const { calls, api } = recordingAPI();
 const client = clientFor(api, new ScheduleFake());
 const cache = new SendMessageCache(client);

 const cv2Payload = new MessagePayload(client, { origin: 'test', reason: 'test' })
  .setFlags(MessageFlags.IsComponentsV2)
  .setComponents([{ type: ComponentType.TextDisplay, content: 'cv2' }]);

 void cache.queueMessage('chan', 'guild', embed(client, 'embed'), 10_000);
 await settle();
 await cache.queueMessage('chan', 'guild', cv2Payload, 0);
 await settle();

 assert.equal(calls.length, 2);
 assert.ok(
  !calls.some((c) => Boolean((c.flags ?? 0) & MessageFlags.IsComponentsV2) && !!c.embeds?.length),
 );
});

test('a merge window lives in schedule data and sends once its key expires', async () => {
 const { calls, api } = recordingAPI();
 const db = new ScheduleFake();
 const client = clientFor(api, db);
 const cache = new SendMessageCache(client);

 const first = cache.queueMessage('chan', 'guild', embed(client, 'a'), 2000);
 const second = cache.queueMessage('chan', 'guild', embed(client, 'b'), 2000);
 await settle();

 assert.equal(calls.length, 0);
 assert.equal(db.ttls.get('scheduled:message-merge:chan'), 2);
 const stored = JSON.parse((await db.get('scheduled-data:message-merge:chan')) ?? '{}') as {
  bodies: CreateMessageOptions[];
 };
 assert.deepEqual(
  stored.bodies.map((b) => b.embeds?.[0]?.description),
  ['a', 'b'],
 );

 await db.expire('message-merge:chan');
 const results = await Promise.all([first, second]);

 assert.equal(calls.length, 1);
 assert.deepEqual(
  calls[0].embeds?.map((e) => e.description),
  ['a', 'b'],
 );
 assert.deepEqual(
  results.map((r) => r?.id),
  ['1', '1'],
 );
 assert.equal(db.values.size, 0);
});

test('reconcile sends a merge whose window closed while the service was down', async () => {
 const { calls, api } = recordingAPI();
 const db = new ScheduleFake();
 const cache = new SendMessageCache(clientFor(api, db));
 await db.set(
  'scheduled-data:message-merge:chan',
  JSON.stringify({
   guildId: 'guild',
   bodies: [{ embeds: [{ description: 'lost' }] }],
   debugInfo: [{ origin: 'test', reason: 'test' }],
  }),
 );

 await cache.reconcile();

 assert.deepEqual(
  calls.map((c) => c.embeds?.[0]?.description),
  ['lost'],
 );
 assert.equal(db.values.size, 0);
});

test('a failing send settles rather than hanging its awaiters', async () => {
 const api = {
  channels: {
   createMessage: async () => {
    throw new Error('Missing Access');
   },
  },
  listenerCount: () => 0,
  emit: () => undefined,
 } as unknown as CustomAPI;

 const client = clientFor(api, null);
 const cache = new SendMessageCache(client);
 const payload = new MessagePayload(client, { origin: 'test', reason: 'test' }).setContent('x');

 const settled = await Promise.race([
  cache.queueMessage('chan', 'guild', payload, 0).then(() => 'settled'),
  new Promise((resolve) => {
   setTimeout(() => resolve('hung'), 500).unref();
  }),
 ]);

 assert.equal(settled, 'settled');
});

test('a send that throws outside the request still settles its awaiters', async () => {
 const { api } = recordingAPI();
 const client = clientFor(api, null, () => {
  throw new Error('malformed payload');
 });
 const cache = new SendMessageCache(client);
 const payload = new MessagePayload(client, { origin: 'test', reason: 'test' }).setContent('x');

 const settled = await Promise.race([
  cache
   .queueMessage('chan', 'guild', payload, 0)
   .then(() => 'resolved')
   .catch(() => 'rejected'),
  new Promise((resolve) => {
   setTimeout(() => resolve('hung'), 500).unref();
  }),
 ]);

 assert.equal(settled, 'rejected');
});

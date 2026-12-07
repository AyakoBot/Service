import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';

import { isBotWebhook, resolveBotWebhook } from './botWebhook.js';

type Hook = { id: string; token?: string; application_id: string | null };

const makeApi = (
 hooks: Hook[] | RequestHandlerError<never>,
 create: unknown = { id: 'new', token: 'nt' },
) => {
 const created: { channelId: string; body: unknown }[] = [];
 const api = {
  botId: 'bot',
  channels: {
   getWebhooks: async () => hooks,
   createWebhook: async (channelId: string, body: unknown) => {
    created.push({ channelId, body });
    return create;
   },
  },
 } as never;
 return { api, created };
};

test('isBotWebhook needs a token and the bot as application', () => {
 assert.equal(isBotWebhook({ token: 't', application_id: 'bot' }, 'bot'), true);
 assert.equal(isBotWebhook({ token: undefined, application_id: 'bot' }, 'bot'), false);
 assert.equal(isBotWebhook({ token: 't', application_id: 'other' }, 'bot'), false);
 assert.equal(isBotWebhook({ token: 't', application_id: null }, 'bot'), false);
});

test('resolveBotWebhook reuses the bot webhook and skips foreign or tokenless ones', async () => {
 const { api, created } = makeApi([
  { id: 'a', token: 'ta', application_id: 'other' },
  { id: 'b', application_id: 'bot' },
  { id: 'c', token: 'tc', application_id: 'bot' },
 ]);
 assert.deepEqual(await resolveBotWebhook.call(api, '10', 'test'), { id: 'c', token: 'tc' });
 assert.equal(created.length, 0);
});

test('resolveBotWebhook creates one named after the bot when none fits', async () => {
 const { api, created } = makeApi([{ id: 'a', token: 'ta', application_id: 'other' }]);
 assert.deepEqual(await resolveBotWebhook.call(api, '10', 'test'), { id: 'new', token: 'nt' });
 assert.deepEqual(created, [{ channelId: '10', body: { name: 'Ayako' } }]);

 const listing = makeApi(new RequestHandlerError({ guildId: 'g' }, 'down') as never);
 assert.deepEqual(await resolveBotWebhook.call(listing.api, '10', 'test'), {
  id: 'new',
  token: 'nt',
 });
});

test('resolveBotWebhook returns null when creating fails or yields no token', async () => {
 const failed = makeApi([], new RequestHandlerError({ guildId: 'g' }, 'down'));
 assert.equal(await resolveBotWebhook.call(failed.api, '10', 'test'), null);
 const tokenless = makeApi([], { id: 'x' });
 assert.equal(await resolveBotWebhook.call(tokenless.api, '10', 'test'), null);
});

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import type Client from '../../Classes/Client.js';

import CustomClient from './CustomClient.js';

const G = '1';
const TOKEN = 'MTIz.a.b';

const stubClient = (row: { token: string | null } | null) => {
 const calls: { base: string[]; token: string[][] } = { base: [], token: [] };
 const base = new EventEmitter();

 const client = {
  passive: true,
  plugins: [],
  tokenBreaker: { read: async () => ({ n: 1, until: Number.MAX_SAFE_INTEGER }) },
  db: { client: { customClient: { findUnique: async () => row } } },
  getBaseAPI: (guildId: string) => {
   calls.base.push(guildId);
   return base;
  },
  getTokenAPI: (token: string, guildId: string) => {
   calls.token.push([token, guildId]);
   return { botId: 'custom' };
  },
 } as unknown as Client;

 return { client, calls, base };
};

test('a passive custom client shares the base API and attaches no listener', async () => {
 const { client, calls, base } = stubClient(null);

 assert.equal(await new CustomClient(client, G).getAPIforGuildId(G), base);
 assert.equal(await new CustomClient(client, G).getAPIforGuildId(G), base);
 assert.deepEqual(calls.base, [G, G]);
 assert.equal(base.listenerCount('error'), 0);
});

test('a passive custom client takes its token API from the client', async () => {
 const { client, calls } = stubClient({ token: TOKEN });

 await new CustomClient(client, G).getCustomAPIforGuildId(G);
 await new CustomClient(client, G).getCustomAPIforGuildId(G);
 assert.deepEqual(calls.token, [
  [TOKEN, G],
  [TOKEN, G],
 ]);
});

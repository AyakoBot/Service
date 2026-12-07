import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { API as CustomAPI } from '@ayako/api';

import type Client from './Client.js';
import EmojiRegistry from './EmojiRegistry.js';

const setup = (passive: boolean, items: { id: string; name: string }[] = []) => {
 const created: string[] = [];
 const reads = { assets: 0 };
 const noop = () => undefined;
 const client = {
  passive,
  plugins: [],
  logger: { warn: noop, error: noop, debug: noop },
 } as unknown as Client;
 const api = {
  botId: 'app',
  applications: {
   getEmojis: async () => ({ items }),
   createEmoji: async ({ name }: { name: string }) => {
    created.push(name);
    return { id: '1', name };
   },
  },
 } as unknown as CustomAPI;
 const registry = new EmojiRegistry(client);
 (registry as unknown as { readAssets: () => Promise<Map<string, string>> }).readAssets =
  async () => {
   reads.assets += 1;
   return new Map([['settings', 'data:image/png;base64,']]);
  };

 return { api, created, reads, registry };
};

test('a passive client never uploads emojis', async () => {
 const { api, created, reads, registry } = setup(true);

 registry.for(api);
 await registry.ensure(api);

 assert.deepEqual(created, []);
 assert.equal(reads.assets, 0);
});

test('a passive client resolves the emojis the app already has', async () => {
 const { api, created, registry } = setup(true, [{ id: '9', name: 'settings' }]);

 await registry.ensure(api);

 assert.deepEqual(created, []);
 assert.equal(registry.forApp('app').settings.id, '9');
});

test('an active client uploads missing emojis', async () => {
 const { api, created, registry } = setup(false);

 registry.for(api);
 await registry.ensure(api);

 assert.deepEqual(created, ['settings']);
});

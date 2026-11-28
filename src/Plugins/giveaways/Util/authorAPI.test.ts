import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';

import type GiveawaysPlugin from '../Plugin.js';

import { authorAPI } from './authorAPI.js';

interface Setup {
 author?: string;
 cached?: string;
 fail?: boolean;
 noCustom?: boolean;
}

const stubAPI = (botId: string, getMessage: () => Promise<unknown> = async () => null) => ({
 botId,
 channels: { getMessage },
});

const setup = ({ author, cached, fail, noCustom }: Setup) => {
 const calls = { fetches: 0 };
 const preferred = stubAPI('preferred', async () => {
  calls.fetches += 1;
  return fail ? new RequestHandlerError({ guildId: 'G' }, 'down') : { author_id: author };
 });
 const apis = {
  preferred,
  custom: stubAPI('custom'),
  fleet: stubAPI('fleet'),
  base: stubAPI('base'),
 };
 const plugin = {
  api: async () => apis.preferred,
  getPluginAPI: () => apis.fleet,
  client: {
   getCustomAPI: async () => (noCustom ? null : apis.custom),
   getBaseAPI: () => apis.base,
   cache: { messages: { get: async () => (cached ? { author_id: cached } : null) } },
  },
 } as unknown as GiveawaysPlugin;

 return { plugin, apis, calls };
};

const resolve = (plugin: GiveawaysPlugin, messageId: string) =>
 authorAPI.call(plugin, 'G', 'C', messageId);

test('authorAPI returns the preferred API when it authored the message', async () => {
 const { plugin, apis } = setup({ author: 'preferred' });
 assert.equal(await resolve(plugin, 'm-preferred'), apis.preferred);
});

test('authorAPI returns the legacy custom API when it authored the message', async () => {
 const { plugin, apis } = setup({ author: 'custom' });
 assert.equal(await resolve(plugin, 'm-custom'), apis.custom);
});

test('authorAPI returns the plugin fleet API when it authored the message', async () => {
 const { plugin, apis } = setup({ author: 'fleet' });
 assert.equal(await resolve(plugin, 'm-fleet'), apis.fleet);
});

test('authorAPI returns the base API when it authored the message', async () => {
 const { plugin, apis } = setup({ author: 'base' });
 assert.equal(await resolve(plugin, 'm-base'), apis.base);
});

test('authorAPI skips a missing legacy custom API', async () => {
 const { plugin, apis } = setup({ author: 'base', noCustom: true });
 assert.equal(await resolve(plugin, 'm-no-custom'), apis.base);
});

test('authorAPI falls back to the preferred API for an unknown author', async () => {
 const { plugin, apis } = setup({ author: 'stranger' });
 assert.equal(await resolve(plugin, 'm-stranger'), apis.preferred);
});

test('authorAPI falls back to the preferred API when the author is missing', async () => {
 const { plugin, apis } = setup({});
 assert.equal(await resolve(plugin, 'm-missing'), apis.preferred);
});

test('authorAPI falls back to the preferred API on a failed fetch and retries', async () => {
 const { plugin, apis, calls } = setup({ fail: true });
 assert.equal(await resolve(plugin, 'm-fail'), apis.preferred);
 assert.equal(await resolve(plugin, 'm-fail'), apis.preferred);
 assert.equal(calls.fetches, 2);
});

test('authorAPI reads the cached author before fetching', async () => {
 const { plugin, apis, calls } = setup({ cached: 'fleet' });
 assert.equal(await resolve(plugin, 'm-cached'), apis.fleet);
 assert.equal(calls.fetches, 0);
});

test('authorAPI fetches each message once', async () => {
 const { plugin, apis, calls } = setup({ author: 'base' });
 assert.equal(await resolve(plugin, 'm-memo'), apis.base);
 assert.equal(await resolve(plugin, 'm-memo'), apis.base);
 assert.equal(calls.fetches, 1);
});

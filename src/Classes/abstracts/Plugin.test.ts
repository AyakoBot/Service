import assert from 'node:assert/strict';
import { test } from 'node:test';

import type Client from '../Client.js';

import Plugin, { PluginName } from './Plugin.js';

const G = '1';
const TOKEN = 'MTIz.a.b';

class Probe extends Plugin {
 name = 'Probe';
 settingName = PluginName.Settings;
 tableName = 'probe';
 customBotPerms = 0n;
 eventHandlers = {} as never;
 languageFiles = {} as never;
 getCommands() {
  return { commands: [], settings: [] } as never;
 }
}

const stubClient = (passive: boolean) => {
 const calls: string[][] = [];
 const base = { botId: 'base' };

 const client = {
  passive,
  cache: {},
  tokenBreaker: { read: async () => ({ n: 1, until: Number.MAX_SAFE_INTEGER }) },
  getTokenAPI: (token: string, guildId: string) => {
   calls.push([token, guildId]);
   return { botId: 'override' };
  },
  getCustomAPI: async () => null,
  getBaseAPI: () => base,
 } as unknown as Client;

 return { client, calls, base };
};

test('a passive plugin takes a gated override API from the client', async () => {
 const { client, calls, base } = stubClient(true);
 const plugin = new Probe(client);

 assert.equal(await plugin.getAPI(G, TOKEN), base);
 assert.equal(await plugin.getAPI(G, TOKEN), base);
 assert.deepEqual(calls, [
  [TOKEN, G],
  [TOKEN, G],
 ]);
});

test('an active plugin builds its override API itself', async () => {
 const { client, calls, base } = stubClient(false);

 assert.equal(await new Probe(client).getAPI(G, TOKEN), base);
 assert.deepEqual(calls, []);
});

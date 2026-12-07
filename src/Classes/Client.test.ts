import assert from 'node:assert/strict';
import { test } from 'node:test';

import { API as CustomAPI } from '@ayako/api';

import Client from './Client.js';

type PluginClass = Parameters<Client['registerPlugin']>[0];

const register = (passive: boolean) => {
 const started: string[] = [];

 class Probe {
  name = 'Probe';
  registerEvents = () => undefined;
  start = () => {
   started.push(this.name);
  };
 }

 const client = {
  passive,
  plugins: [],
  logger: { debug: () => undefined },
 } as unknown as Client;

 Client.prototype.registerPlugin.call(client, Probe as unknown as PluginClass);

 return { client, started };
};

test('a passive client registers plugins without starting them', () => {
 const { client, started } = register(true);

 assert.equal(client.plugins.length, 1);
 assert.deepEqual(started, []);
});

test('an active client starts each plugin once', () => {
 const { client, started } = register(false);

 assert.equal(client.plugins.length, 1);
 assert.deepEqual(started, ['Probe']);
});

const TOKEN = 'MTIz.a.b';

const apiHost = (passive: boolean) =>
 ({ passive, passiveAPIs: new Map(), logger: {}, cache: {} }) as unknown as Client;

const apiFor = (client: Client, token: string, guildId: string) =>
 Client.prototype.apiFor.call(client, token, guildId);

test('a passive client reuses one API per token and guild', () => {
 const client = apiHost(true);
 const first = apiFor(client, TOKEN, 'g1');

 assert.ok(first instanceof CustomAPI);
 assert.equal(apiFor(client, `Bot ${TOKEN}`, 'g1'), first);
 assert.notEqual(apiFor(client, TOKEN, 'g2'), first);
 assert.notEqual(apiFor(client, 'NDU2.a.b', 'g1'), first);
});

test('an active client builds a fresh API on every call', () => {
 const client = apiHost(false);

 assert.notEqual(apiFor(client, TOKEN, 'g1'), apiFor(client, TOKEN, 'g1'));
});

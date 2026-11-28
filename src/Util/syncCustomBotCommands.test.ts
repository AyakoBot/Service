import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type Client from '../Classes/Client.js';

import syncCustomBotCommands from './syncCustomBotCommands.js';

const command = (name: string) => ({ toJSON: () => ({ name, description: name }) });

interface StubPlugin {
 name: string;
 commands?: string[];
 universal?: string[];
 targets?: Array<{ token: string; guildId: string }>;
 guildCommands?: (guildId: string, botId: string) => string[];
}

const stub = (plugins: StubPlugin[]) => {
 const writes: Array<{ token: string; guildId: string; names: string[] }> = [];
 const hookCalls: Array<[string, string]> = [];

 const client = {
  logger: { log: () => undefined, error: () => undefined },
  plugins: plugins.map((plugin) => ({
   name: plugin.name,
   getCommands: () => ({ commands: (plugin.commands ?? []).map(command) }),
   getUniversalCommands: () => (plugin.universal ?? []).map((name) => command(name).toJSON()),
   getCustomBotTargets: plugin.targets ? async () => plugin.targets : undefined,
   getGuildCommands: plugin.guildCommands
    ? async (guildId: string, botId: string) => {
       hookCalls.push([guildId, botId]);
       return plugin.guildCommands!(guildId, botId).map((name) => command(name).toJSON());
      }
    : undefined,
  })),
  getTokenAPI: (token: string) => ({
   botId: `bot-${token}`,
   applicationCommands: {
    bulkOverwriteGuildCommands: async (guildId: string, body: Array<{ name: string }>) => {
     writes.push({ token, guildId, names: body.map((entry) => entry.name).sort() });
     return [];
    },
   },
  }),
 } as unknown as Client;

 return { client, writes, hookCalls };
};

describe('syncCustomBotCommands', () => {
 it('still writes every group when a per-guild hook fails', async () => {
  const { client, writes } = stub([
   { name: 'a', commands: ['ticket'], targets: [{ token: 'T', guildId: 'G' }] },
   {
    name: 'broken',
    guildCommands: () => {
     throw new Error('db down');
    },
   },
  ]);

  await syncCustomBotCommands.call(client);

  assert.deepEqual(writes, [{ token: 'T', guildId: 'G', names: ['ticket'] }]);
 });

 it('writes one merged body per bot and guild when plugins share a custom bot', async () => {
  const { client, writes } = stub([
   { name: 'a', commands: ['ticket', 'help'], targets: [{ token: 'T', guildId: 'G' }] },
   { name: 'b', commands: ['giveaway', 'help'], targets: [{ token: 'T', guildId: 'G' }] },
   { name: 'c', universal: ['help', 'ping'] },
  ]);

  await syncCustomBotCommands.call(client);

  assert.deepEqual(writes, [
   { token: 'T', guildId: 'G', names: ['giveaway', 'help', 'ping', 'ticket'] },
  ]);
 });

 it('adds per-guild plugin commands for the bot that serves them', async () => {
  const { client, writes, hookCalls } = stub([
   { name: 'a', commands: ['ticket'], targets: [{ token: 'T', guildId: 'G' }, { token: 'U', guildId: 'H' }] },
   {
    name: 'verification',
    guildCommands: (guildId, botId) => (guildId === 'G' && botId === 'bot-T' ? ['bypass'] : []),
   },
  ]);

  await syncCustomBotCommands.call(client);

  assert.deepEqual(
   writes.sort((x, y) => x.guildId.localeCompare(y.guildId)),
   [
    { token: 'T', guildId: 'G', names: ['bypass', 'ticket'] },
    { token: 'U', guildId: 'H', names: ['ticket'] },
   ],
  );
  assert.deepEqual(hookCalls.sort(), [
   ['G', 'bot-T'],
   ['H', 'bot-U'],
  ]);
 });
});

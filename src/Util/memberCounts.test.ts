import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';

import type Client from '../Classes/Client.js';

import { countBots, memberCountVars, usesPlaceholder } from './memberCounts.js';
import { MessagePlaceholder } from './messagePlaceholders.js';

const users: Record<string, { bot?: boolean }> = {
 human: {},
 botA: { bot: true },
 botB: { bot: true },
 botC: { bot: true },
 botLeft: { bot: true },
};

const departed = new Set(['botLeft']);

const client = {
 cache: {
  members: {
   keystore: (guildId: string) => `keystore:members:${guildId}`,
   redis: {
    hkeys: async () => [...Object.keys(users), 'expired'].map((id) => `cache:members:g:${id}`),
   },
   get: async (_guildId: string, id: string) =>
    users[id] && !departed.has(id) ? { user_id: id } : null,
  },
  users: { get: async (id: string) => users[id] ?? null },
 },
} as unknown as Client;

const emptyCache = {
 cache: {
  members: { keystore: () => '', redis: { hkeys: async () => [] }, get: async () => null },
  users: { get: async () => null },
 },
} as unknown as Client;

const unreadable = new RequestHandlerError({ guildId: 'g' }, 'missing Manage Server');

const botIntegration = { type: 'discord', scopes: ['applications.commands', 'bot'] };

const source = (total: number | undefined, cache = client, integrations: unknown = unreadable) => {
 const calls: string[] = [];
 const host = {
  client: cache,
  name: 'test',
  getAPI: async () => {
   calls.push('getAPI');
   return {
    guilds: {
     get: async () => ({ approximate_member_count: total }),
     getIntegrations: async () => {
      calls.push('getIntegrations');
      return integrations;
     },
    },
   };
  },
 } as unknown as ThisParameterType<typeof memberCountVars>;
 return { host, calls };
};

test('countBots counts present bot members and skips departed bots and uncached users', async () => {
 assert.equal(await countBots.call(client, 'g'), 3);
});

test('memberCountVars counts bots from the bot-scoped integrations', async () => {
 const integrations = [
  botIntegration,
  { type: 'discord', scopes: ['applications.commands'] },
  { type: 'discord', scopes: ['webhook.incoming'] },
  { type: 'twitch' },
 ];
 const { host } = source(8, client, integrations);
 const vars = await memberCountVars.call(host, 'g', { content: '{{humancount}} / {{botcount}}' });
 assert.deepEqual(vars, { membercount: '8', humancount: '7', botcount: '1' });
});

test('memberCountVars falls back to the member cache when integrations cannot be read', async () => {
 const { host } = source(8);
 const vars = await memberCountVars.call(host, 'g', { content: '{{humancount}} / {{botcount}}' });
 assert.deepEqual(vars, { membercount: '8', humancount: '5', botcount: '3' });
});

test('memberCountVars falls back to the member cache when the integration list is full', async () => {
 const { host } = source(
  80,
  client,
  Array.from({ length: 50 }, () => botIntegration),
 );
 const vars = await memberCountVars.call(host, 'g', { content: '{{botcount}}' });
 assert.deepEqual(vars, { membercount: '80', humancount: '77', botcount: '3' });
});

test('memberCountVars skips the bot scan when only membercount is used', async () => {
 const { host, calls } = source(8, client, [botIntegration]);
 const vars = await memberCountVars.call(host, 'g', { content: '{{membercount}}' });
 assert.deepEqual(vars, { membercount: '8', humancount: '', botcount: '' });
 assert.deepEqual(calls, ['getAPI']);
});

test('memberCountVars does nothing when no count placeholder is used', async () => {
 const { host, calls } = source(8);
 assert.deepEqual(await memberCountVars.call(host, 'g', { content: '{{user}}' }), {});
 assert.deepEqual(calls, []);
});

test('memberCountVars leaves humancount empty when the total is unknown', async () => {
 const { host } = source(undefined);
 const vars = await memberCountVars.call(host, 'g', { content: '{{humancount}}' });
 assert.deepEqual(vars, { membercount: '', humancount: '', botcount: '3' });
});

test('an empty member cache leaves both counts empty instead of claiming zero bots', async () => {
 assert.equal(await countBots.call(emptyCache, 'g'), null);
 const { host } = source(8, emptyCache);
 const vars = await memberCountVars.call(host, 'g', { content: '{{humancount}} / {{botcount}}' });
 assert.deepEqual(vars, { membercount: '8', humancount: '', botcount: '' });
});

test('usesPlaceholder tolerates whitespace and undefined', () => {
 assert.equal(usesPlaceholder({ title: '{{ botcount }}' }, [MessagePlaceholder.BotCount]), true);
 assert.equal(usesPlaceholder({ title: '{{botcounts}}' }, [MessagePlaceholder.BotCount]), false);
 assert.equal(usesPlaceholder(undefined, [MessagePlaceholder.BotCount]), false);
});

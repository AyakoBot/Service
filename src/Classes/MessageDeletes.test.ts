import assert from 'node:assert/strict';
import { test } from 'node:test';

import ScheduleFake, { settle } from '../Util/scheduleFake.js';

import type Client from './Client.js';
import MessageDeletes from './MessageDeletes.js';

const setup = () => {
 const db = new ScheduleFake();
 const deleted: string[] = [];
 const apiFor: string[] = [];
 const api = {
  channels: {
   deleteMessage: async (channelId: string, messageId: string) => {
    deleted.push(`${channelId}/${messageId}`);
    return undefined;
   },
  },
 };
 const plugin = {
  name: 'Bump Reminders',
  getAPI: async (guildId: string) => {
   apiFor.push(`plugin:${guildId}`);
   return api;
  },
  nonFatalError: () => undefined,
 };
 const client = {
  cache: { scheduleDb: db, on: db.on.bind(db) },
  plugins: [plugin],
  getAPI: async (guildId: string) => {
   apiFor.push(`client:${guildId}`);
   return api;
  },
 } as unknown as Client;

 return { db, deleted, apiFor, deletes: new MessageDeletes(client) };
};

const job = (messageIds: string[]) => ({
 plugin: 'Bump Reminders',
 guildId: 'g',
 channelId: 'c',
 messageIds,
 reason: 'cleanup',
});

test('a delete runs as the owning plugin once its key expires', async () => {
 const { db, deleted, apiFor, deletes } = setup();

 await deletes.later(job(['m1', 'm2']), 5);
 assert.equal(db.ttls.get('scheduled:message-delete:c:m1'), 5);
 assert.deepEqual(deleted, []);

 await db.expire('message-delete:c:m1');
 await settle();

 assert.deepEqual(deleted, ['c/m1', 'c/m2']);
 assert.deepEqual(apiFor, ['plugin:g']);
 assert.equal(db.values.size, 0);
});

test('reconcile runs deletes whose key lapsed while the service was down', async () => {
 const { db, deleted, deletes } = setup();
 await deletes.later(job(['old']), 5);
 await deletes.later(job(['new']), 5);
 await db.lapse('message-delete:c:old');

 await deletes.reconcile();

 assert.deepEqual(deleted, ['c/old']);
 assert.equal(db.ttls.get('scheduled:message-delete:c:new'), 5);
});

test('a delete with no message ids arms nothing', async () => {
 const { db, deletes } = setup();
 await deletes.later(job([]), 5);
 assert.equal(db.values.size, 0);
});

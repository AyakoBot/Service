import assert from 'node:assert/strict';
import { test } from 'node:test';

import type Client from '../Classes/Client.js';

import { arm, claim, setData } from './schedule.js';
import ScheduleFake from './scheduleFake.js';

const clientWith = (db: ScheduleFake) => ({ cache: { scheduleDb: db } }) as unknown as Client;

test('claim hands the data to exactly one caller and clears both keys', async () => {
 const db = new ScheduleFake();
 const client = clientWith(db);
 await arm.call(client, 'job:1', 'payload', 5);

 const results = await Promise.all([claim.call(client, 'job:1'), claim.call(client, 'job:1')]);

 assert.deepEqual(results.filter(Boolean), ['payload']);
 assert.equal(db.values.size, 0);
});

test('claim returns null when nothing is stored', async () => {
 assert.equal(await claim.call(clientWith(new ScheduleFake()), 'job:missing'), null);
});

test('setData rewrites the payload without touching the marker', async () => {
 const db = new ScheduleFake();
 const client = clientWith(db);
 await arm.call(client, 'job:1', 'a', 5);

 await setData.call(client, 'job:1', 'b');

 assert.equal(await db.get('scheduled-data:job:1'), 'b');
 assert.equal(db.ttls.get('scheduled:job:1'), 5);
});

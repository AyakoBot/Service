import assert from 'node:assert/strict';
import { test } from 'node:test';

import ScheduleFake, { settle } from '../../../Util/scheduleFake.js';
import type GiveawaysPlugin from '../Plugin.js';

import { cancelRender, reconcileRenders, renderExpired, renderSoon } from './render.js';

const setup = () => {
 const db = new ScheduleFake();
 const reads: string[] = [];
 const plugin = {
  isEnabled: () => true,
  nonFatalError: () => undefined,
  client: {
   cache: { scheduleDb: db },
   db: {
    client: {
     giveaway: {
      findUnique: async ({ where }: { where: { message: string } }) => {
       reads.push(where.message);
       return null;
      },
     },
    },
   },
  },
 } as unknown as GiveawaysPlugin;
 return { db, reads, plugin };
};

test('repeated entries arm one coalesced render', async () => {
 const { db, plugin } = setup();
 let arms = 0;
 const set = db.set;
 db.set = async (key: string, value: string, ...args: unknown[]) => {
  if (key.startsWith('scheduled:')) arms += 1;
  return set(key, value, ...args);
 };

 renderSoon.call(plugin, 'm1');
 await settle();
 renderSoon.call(plugin, 'm1');
 await settle();

 assert.equal(arms, 1);
 assert.equal(db.ttls.get('scheduled:giveaways:render:m1'), 3);
});

test('an expired render re-reads the giveaway and clears its keys', async () => {
 const { db, reads, plugin } = setup();
 renderSoon.call(plugin, 'm1');
 await settle();
 await db.lapse('giveaways:render:m1');

 await renderExpired.call(plugin, 'scheduled:giveaways:render:m1');

 assert.deepEqual(reads, ['m1']);
 assert.equal(db.values.size, 0);
});

test('reconcile renders giveaways whose key lapsed while the service was down', async () => {
 const { db, reads, plugin } = setup();
 renderSoon.call(plugin, 'old');
 renderSoon.call(plugin, 'new');
 await settle();
 await db.lapse('giveaways:render:old');

 await reconcileRenders.call(plugin);

 assert.deepEqual(reads, ['old']);
});

test('cancelRender drops a pending render', async () => {
 const { db, reads, plugin } = setup();
 renderSoon.call(plugin, 'm1');
 await settle();

 await cancelRender.call(plugin, 'm1');
 await renderExpired.call(plugin, 'scheduled:giveaways:render:m1');

 assert.deepEqual(reads, []);
 assert.equal(db.values.size, 0);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type RPPlugin from '../Plugin.js';

import RPCounts, { CountPhrase, countPhrase } from './RPCounts.js';

interface Where {
 command: string;
 actorId?: string;
 targetId: { in: string[] };
}

const fakeCounts = (seed: [string, string, string, number][] = []) => {
 const rows = new Map(seed.map(([c, t, a, n]) => [`${c}|${t}|${a}`, n]));
 const entries = () =>
  [...rows.entries()].map(([key, count]) => {
   const [command, targetId, actorId] = key.split('|');
   return { command, targetId, actorId, count };
  });
 const matches = (where: Where) =>
  entries().filter(
   (r) =>
    r.command === where.command &&
    where.targetId.in.includes(r.targetId) &&
    (where.actorId === undefined || r.actorId === where.actorId),
  );

 return {
  rows,
  rPCount: {
   createMany: async ({ data }: { data: { command: string; targetId: string; actorId: string }[] }) => {
    data.forEach((d) => {
     const key = `${d.command}|${d.targetId}|${d.actorId}`;
     if (!rows.has(key)) rows.set(key, 0);
    });
   },
   updateMany: async ({ where }: { where: Where }) => {
    matches(where).forEach((r) =>
     rows.set(`${r.command}|${r.targetId}|${r.actorId}`, r.count + 1),
    );
   },
   groupBy: async ({ where }: { where: Where }) =>
    where.targetId.in.map((targetId) => ({
     targetId,
     _sum: {
      count: matches(where)
       .filter((r) => r.targetId === targetId)
       .reduce((sum, r) => sum + r.count, 0),
     },
    })),
   findMany: async ({ where }: { where: Where }) => matches(where),
  },
 };
};

test('recording counts each target once, skips the author and reports totals', async () => {
 const db = fakeCounts([['hug', 't1', 'other', 2]]);
 const counts = new RPCounts({ client: { db: { client: db } } } as unknown as RPPlugin);

 const lines = await counts.record('hug', 'a', ['t1', 't1', 'a', 't2']);

 assert.deepEqual(lines, [
  { targetId: 't1', total: 3, mine: 1 },
  { targetId: 't2', total: 1, mine: 1 },
 ]);
 assert.equal(db.rows.has('hug|a|a'), false);
});

test('an action aimed only at the author records nothing', async () => {
 const db = fakeCounts();
 const counts = new RPCounts({ client: { db: { client: db } } } as unknown as RPPlugin);

 assert.deepEqual(await counts.record('hug', 'a', ['a']), []);
 assert.equal(db.rows.size, 0);
});

test('the count phrase fits first, only-by-author and shared totals', () => {
 assert.equal(countPhrase({ targetId: 't', total: 1, mine: 1 }), CountPhrase.First);
 assert.equal(countPhrase({ targetId: 't', total: 4, mine: 4 }), CountPhrase.All);
 assert.equal(countPhrase({ targetId: 't', total: 4, mine: 1 }), CountPhrase.Some);
});

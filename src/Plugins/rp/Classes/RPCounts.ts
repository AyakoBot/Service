import type RPPlugin from '../Plugin.js';

type RPTranslator = Awaited<ReturnType<RPPlugin['t']>>;

export enum CountPhrase {
 First = 'first',
 All = 'all',
 Some = 'some',
}

export interface CountLine {
 targetId: string;
 total: number;
 mine: number;
}

type CountVars = {
 target: string;
 done: string;
 author: string;
 total: string;
 mine: string;
};

export const countPhrase = ({ total, mine }: CountLine): CountPhrase => {
 if (total <= 1) return CountPhrase.First;
 return mine >= total ? CountPhrase.All : CountPhrase.Some;
};

const phrases: Record<CountPhrase, (t: RPTranslator, vars: CountVars) => string> = {
 [CountPhrase.First]: (t, { target, done, author }) => t.count.first({ target, done, author }),
 [CountPhrase.All]: (t, { target, done, author, total }) =>
  t.count.all({ target, done, author, total }),
 [CountPhrase.Some]: (t, vars) => t.count.some(vars),
};

export default class RPCounts {
 plugin: RPPlugin;

 constructor(plugin: RPPlugin) {
  this.plugin = plugin;
 }

 record = async (command: string, actorId: string, targetIds: string[]): Promise<CountLine[]> => {
  const targets = [...new Set(targetIds)].filter((id) => id !== actorId);
  if (!targets.length) return [];

  const db = this.plugin.client.db.client.rPCount;
  const where = { command, actorId, targetId: { in: targets } };

  await db.createMany({
   data: targets.map((targetId) => ({ command, targetId, actorId })),
   skipDuplicates: true,
  });
  await db.updateMany({ where, data: { count: { increment: 1 } } });

  const [totals, own] = await Promise.all([
   db.groupBy({
    by: ['targetId'],
    where: { command, targetId: { in: targets } },
    _sum: { count: true },
   }),
   db.findMany({ where }),
  ]);

  return targets.map((targetId) => ({
   targetId,
   total: totals.find((row) => row.targetId === targetId)?._sum.count ?? 0,
   mine: own.find((row) => row.targetId === targetId)?.count ?? 0,
  }));
 };

 describe = (t: RPTranslator, line: CountLine, done: string, authorId: string): string =>
  phrases[countPhrase(line)](t, {
   target: `<@${line.targetId}>`,
   done,
   author: `<@${authorId}>`,
   total: String(line.total),
   mine: String(line.mine),
  });
}

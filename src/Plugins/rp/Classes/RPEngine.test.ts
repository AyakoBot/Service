import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Prisma } from '@ayako/database';
import {
 ApplicationCommandOptionType,
 ButtonStyle,
 ComponentType,
 MessageFlags,
} from 'discord-api-types/v10';

import { interactions } from '../Constants/interactions.js';
import type RPPlugin from '../Plugin.js';
import { packUserId } from '../Util/packUsers.js';

import RPEngine from './RPEngine.js';

interface Stubbed {
 filterBlocked: (group: string[]) => Promise<string[]>;
 buildDesc: () => string;
 assembleDescBlock: () => string;
 freshSurface: () => unknown;
 storeReplyState: (
  cmd: unknown,
  authorId: string,
  commandName: string,
  initial: boolean,
 ) => Promise<void>;
 sendMessageAction: (...args: unknown[]) => Promise<void>;
}

interface Node {
 type: number;
 content?: string;
 custom_id?: string;
 style?: number;
 emoji?: unknown;
 options?: { emoji?: unknown }[];
 components?: Node[];
}

interface Real {
 buildReplyRow: (opts: Record<string, unknown>) => Node;
 handleMore: (cmd: unknown, packedUsers: string[]) => Promise<void>;
 handlePick: (cmd: unknown, commandName: string) => Promise<void>;
}

interface Execute {
 app: string;
 token: string;
 body: { flags: number; components: Node[] };
}

const author = '111111111111111111';
const target = '222222222222222222';

const route = (name: string, ...args: string[]) => [name, ...args].join('_');

const rowsOf = (container: Node) =>
 (container.components ?? []).filter((c) => c.type === ComponentType.ActionRow);

const pickerT = {
 picker: {
  other: () => 'Other',
  title: ({ user }: { user: string }) => `Reply to ${user}`,
  placeholder: () => 'Pick',
  expired: () => 'expired',
  moods: { affection: () => 'Affection', playful: () => 'Playful', reactions: () => 'Reactions' },
 },
 interactions: {
  hug: {
   self: () => 'self',
   others: ({ author: who, targets }: { author: string; targets: string }) =>
    `${who} hugs ${targets}`,
  },
 },
 base: { t: { and: () => 'and' } },
 errors: { notYours: () => 'not yours', cantRP: () => 'cant' },
 gifSrc: () => 'src',
};

const noCounts = { record: async () => [], describe: () => '' };

const stateStore = (stored: unknown[][]) => ({
 cachePub: {
  set: async (...args: unknown[]) => {
   stored.push(args);
  },
 },
});

test('storeReplyState reads the reply through the app that ran the interaction', async () => {
 const calls: string[] = [];
 const stored: unknown[][] = [];
 const replyFrom = (name: string, id: string) => ({
  interactions: {
   getOriginalReply: async () => {
    calls.push(name);
    return { id };
   },
  },
 });
 const plugin = {
  getInteractionAPI: async () => replyFrom('invoker', 'm1'),
  getAPI: async () => replyFrom('guild', 'm2'),
  client: { getBaseAPI: () => replyFrom('base', 'm3'), cache: stateStore(stored) },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as Stubbed;

 await engine.storeReplyState(
  { guild_id: 'g1', token: 't', application_id: 'a1' },
  'u1',
  'hug',
  true,
 );
 await engine.storeReplyState({ token: 't', application_id: 'a1' }, 'u1', 'hug', true);

 assert.deepEqual(calls, ['invoker', 'invoker']);
 assert.equal(stored[0]?.[0], 'rp:msg:m1');
});

test('a prefix action is posted, mentioned and cleaned up through one bot', async () => {
 const calls: string[] = [];
 const api = {
  channels: {
   deleteMessage: async () => {
    calls.push('delete');
   },
   createMessage: async () => {
    calls.push('create');
    return { id: 'm9', channel_id: 'c1' };
   },
   editMessage: async () => {
    calls.push('edit');
    return {};
   },
  },
 };
 const plugin = {
  getAPI: async () => api,
  counts: noCounts,
  gifs: { get: async () => null },
  client: {
   cache: stateStore([]),
   getAPI: async () => {
    calls.push('other bot');
    return api;
   },
   sendMessageCache: {
    queueMessage: async () => {
     calls.push('queue');
     return undefined;
    },
   },
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as Stubbed;
 engine.filterBlocked = async (group) => group;
 engine.buildDesc = () => 'desc';
 engine.assembleDescBlock = () => 'block';
 engine.freshSurface = () => ({ flags: 0, content: '', embeds: [], components: [] });

 await engine.sendMessageAction(
  { guild_id: 'g1', channel_id: 'c1', id: 'trigger', author: { id: '111111111111111111' } },
  'hug',
  '',
  ['222222222222222222'],
  interactions.find((c) => c.name === 'hug'),
  { ...pickerT, interactions: { hug: {} }, errors: {} },
  { legacy: false, editReplies: true, gifSize: 'Thumbnail' },
  true,
 );

 assert.deepEqual(calls, ['delete', 'create', 'edit']);
});

test('reply buttons carry colour, no emoji, and end with the picker button', () => {
 const engine = new RPEngine({ getRoute: route } as unknown as RPPlugin) as unknown as Real;
 const build = (request: boolean) =>
  engine.buildReplyRow({
   entry: interactions.find((c) => c.name === 'kiss'),
   lan: { self: () => '', buttons: { kiss: () => 'Kiss', bonk: () => 'Bonk' } },
   packedTargets: ['abc'],
   request,
   otherLabel: 'Other',
  });

 assert.deepEqual(
  (build(true).components ?? []).map((b) => [b.custom_id, b.style, b.emoji]),
  [
   ['rp/react_kiss_abc', ButtonStyle.Success, undefined],
   ['rp/react_bonk_abc', ButtonStyle.Secondary, undefined],
   ['rp/more_abc', ButtonStyle.Secondary, undefined],
  ],
 );
 assert.equal(build(false).components?.[0].style, ButtonStyle.Primary);
});

test('the picker button refuses users the action was not aimed at', async () => {
 const calls: string[] = [];
 const plugin = {
  getRoute: route,
  t: async () => pickerT,
  counts: noCounts,
  client: {
   getBaseAPI: () => ({
    interactions: {
     reply: async () => {
      calls.push('reply');
     },
     deferMessageUpdate: async () => {
      calls.push('defer');
     },
    },
   }),
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as Real;

 await engine.handleMore(
  { id: 'i1', token: 'tok', member: { user: { id: author } }, message: { id: 'm1' } },
  [packUserId(target)],
 );

 assert.deepEqual(calls, ['reply']);
});

test('the picker button opens a private picker and remembers the button token', async () => {
 const calls: string[] = [];
 const stored: unknown[][] = [];
 const executes: Execute[] = [];
 const plugin = {
  getRoute: route,
  t: async () => pickerT,
  counts: noCounts,
  getInteractionAPI: async (invoked: { application_id: string }) => ({
   interactions: {
    followUp: async (token: string, body: Execute['body']) => {
     calls.push('followUp');
     executes.push({ app: invoked.application_id, token, body });
     return { id: 'p1' };
    },
   },
  }),
  client: {
   getBaseAPI: () => ({
    interactions: {
     deferMessageUpdate: async () => {
      calls.push('defer');
     },
    },
   }),
   cache: stateStore(stored),
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as Real;

 await engine.handleMore(
  {
   id: 'i1',
   token: 'tok',
   application_id: 'a1',
   member: { user: { id: target } },
   message: { id: 'm1', interaction_metadata: { user: { id: author } } },
  },
  [packUserId(target)],
 );

 const [sent] = executes;
 const selects = rowsOf(sent.body.components[0]).map((r) => r.components?.[0]);

 assert.deepEqual(calls, ['defer', 'followUp']);
 assert.deepEqual([sent.app, sent.token], ['a1', 'tok']);
 assert.ok(sent.body.flags & MessageFlags.Ephemeral);
 assert.deepEqual(
  selects.map((s) => s?.custom_id),
  ['rp/pick_affection', 'rp/pick_playful', 'rp/pick_reactions'],
 );
 assert.equal(
  selects.reduce((sum, s) => sum + (s?.options?.length ?? 0), 0),
  interactions.filter((c) => c.users && !c.aliasOf).length,
 );
 assert.ok(selects.every((s) => (s?.options ?? []).every((o) => o.emoji === undefined)));
 assert.equal(stored[0]?.[0], 'rp:pick:p1');
 assert.deepEqual(JSON.parse(String(stored[0]?.[1])), {
  token: 'tok',
  app: 'a1',
  message: 'm1',
  users: [packUserId(target)],
 });
 assert.ok(Number(stored[0]?.[3]) <= 900);
});

test('a pick on an expired picker says so and edits nothing', async () => {
 const calls: string[] = [];
 const plugin = {
  getRoute: route,
  t: async () => pickerT,
  counts: noCounts,
  client: {
   getBaseAPI: () => ({
    interactions: {
     reply: async () => {
      calls.push('reply');
     },
    },
   }),
   cache: { cachePub: { get: async () => null } },
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as Real;

 await engine.handlePick(
  { id: 'i2', token: 'sel', member: { user: { id: target } }, message: { id: 'p1' } },
  'hug',
 );

 assert.deepEqual(calls, ['reply']);
});

test('a pick acknowledges first, then edits the public message through the button token', async () => {
 const calls: string[] = [];
 const stored: unknown[][] = [];
 const edits: { components: Node[] }[] = [];
 const state = { token: 'btn', app: 'a1', message: 'm1', users: [packUserId(target)] };
 const old = {
  type: ComponentType.Container,
  components: [
   { type: ComponentType.TextDisplay, content: 'old' },
   { type: ComponentType.ActionRow, components: [] },
  ],
 };
 const plugin = {
  getRoute: route,
  t: async () => pickerT,
  counts: noCounts,
  gifs: { get: async () => ({}) },
  getInteractionAPI: async () => ({}),
  client: {
   getBaseAPI: () => ({
    interactions: {
     deferMessageUpdate: async () => {
      calls.push('defer');
     },
    },
    webhooks: {
     getMessage: async (app: string, token: string) => {
      calls.push(`get:${app}:${token}`);
      return {
       id: 'm1',
       flags: MessageFlags.IsComponentsV2,
       components: [old],
       interaction_metadata: { user: { id: author } },
      };
     },
     editMessage: async (app: string, token: string, _id: string, body: { components: Node[] }) => {
      calls.push(`edit:${app}:${token}`);
      edits.push(body);
      return { id: 'm1' };
     },
     deleteMessage: async (app: string, token: string) => {
      calls.push(`delete:${app}:${token}`);
     },
    },
   }),
   cache: {
    cachePub: {
     get: async (key: string) => (key === 'rp:pick:p1' ? JSON.stringify(state) : null),
     set: async (...args: unknown[]) => {
      stored.push(args);
     },
    },
   },
   db: {
    client: {
     rPSetting: { findFirst: async () => null },
     rPBlock: { findMany: async () => [] },
    },
   },
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as Real;

 await engine.handlePick(
  {
   id: 'i2',
   token: 'sel',
   application_id: 'a2',
   guild_id: 'g1',
   member: { user: { id: target } },
   message: { id: 'p1' },
  },
  'hug',
 );

 const [fresh, kept] = edits[0].components;

 assert.deepEqual(calls, ['defer', 'get:a1:btn', 'edit:a1:btn', 'delete:a2:sel']);
 assert.ok(JSON.stringify(fresh).includes(`<@${target}> hugs <@${author}>`));
 assert.deepEqual(rowsOf(kept), []);
 assert.equal(stored[0]?.[0], 'rp:msg:m1');
});

test('with chain edits off, a pick reposts the chain through the button token', async () => {
 const calls: string[] = [];
 const stored: unknown[][] = [];
 const state = { token: 'btn', app: 'a1', message: 'm1', users: [packUserId(target)] };
 const plugin = {
  getRoute: route,
  t: async () => pickerT,
  counts: noCounts,
  gifs: { get: async () => ({}) },
  getInteractionAPI: async (invoked: { application_id: string }) => ({
   interactions: {
    followUp: async (token: string) => {
     calls.push(`followUp:${invoked.application_id}:${token}`);
     return { id: 'm2' };
    },
   },
  }),
  client: {
   getBaseAPI: () => ({
    interactions: {
     deferMessageUpdate: async () => {
      calls.push('defer');
     },
    },
    webhooks: {
     getMessage: async (app: string, token: string) => {
      calls.push(`get:${app}:${token}`);
      return { id: 'm1', components: [], interaction_metadata: { user: { id: author } } };
     },
     editMessage: async (app: string, token: string) => {
      calls.push(`edit:${app}:${token}`);
      return { id: 'm1' };
     },
     deleteMessage: async (app: string, token: string) => {
      calls.push(`delete:${app}:${token}`);
     },
    },
   }),
   cache: {
    cachePub: {
     get: async (key: string) => (key === 'rp:pick:p1' ? JSON.stringify(state) : null),
     set: async (...args: unknown[]) => {
      stored.push(args);
     },
    },
   },
   db: {
    client: {
     rPSetting: { findFirst: async () => ({ editReplies: false }) },
     rPBlock: { findMany: async () => [] },
    },
   },
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as Real;

 await engine.handlePick(
  {
   id: 'i2',
   token: 'sel',
   application_id: 'a1',
   guild_id: 'g1',
   member: { user: { id: target } },
   message: { id: 'p1' },
  },
  'hug',
 );

 assert.deepEqual(calls, [
  'defer',
  'get:a1:btn',
  'delete:a1:btn',
  'followUp:a1:btn',
  'delete:a1:sel',
 ]);
 assert.equal(stored[0]?.[0], 'rp:msg:m2');
});

interface Sent {
 flags?: number;
 content?: string;
 embeds?: { description?: string; thumbnail?: unknown; image?: unknown; footer?: unknown }[];
 components?: Node[];
}

const gifUrl = 'https://gif.example/h.gif';

const slashPlugin = (sent: Sent[], setting: Record<string, unknown>) => ({
 getRoute: route,
 t: async () => pickerT,
 counts: noCounts,
 gifs: { get: async () => ({ url: gifUrl, animeName: 'Show' }) },
 getInteractionAPI: async () => ({ interactions: { getOriginalReply: async () => null } }),
 client: {
  getBaseAPI: () => ({
   interactions: {
    reply: async (_id: string, _token: string, body: Sent) => {
     sent.push(body);
    },
   },
  }),
  cache: stateStore([]),
  db: {
   client: {
    rPSetting: { findFirst: async () => setting },
    rPBlock: { findMany: async () => [] },
   },
  },
 },
});

const slash = {
 id: 'i1',
 token: 'tok',
 application_id: 'a1',
 guild_id: 'g1',
 member: { user: { id: author } },
 data: {
  name: 'hug',
  options: [{ name: 'user', type: ApplicationCommandOptionType.User, value: target }],
 },
};

const runSlash = async (gifSize: string): Promise<Sent> => {
 const sent: Sent[] = [];
 const plugin = slashPlugin(sent, { gifSize, legacy: false, editReplies: true });
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as {
  handleCommand: (cmd: unknown) => Promise<void>;
 };

 await engine.handleCommand(slash);
 return sent[0];
};

test('a slash action on the small size replies with an embed that keeps the gif ratio', async () => {
 const body = await runSlash('Thumbnail');

 assert.equal((body.flags ?? 0) & MessageFlags.IsComponentsV2, 0);
 assert.equal(body.content, `<@${target}>`);
 assert.deepEqual(body.embeds?.[0].thumbnail, { url: gifUrl });
 assert.deepEqual(body.embeds?.[0].footer, { text: 'src Show' });
 assert.equal(body.components?.[0].type, ComponentType.ActionRow);
});

test('a slash action on the large size replies with components and a full-size gif', async () => {
 const body = await runSlash('Large');
 const json = JSON.stringify(body.components);

 assert.ok((body.flags ?? 0) & MessageFlags.IsComponentsV2);
 assert.equal(body.embeds, undefined);
 assert.ok(json.includes(`"type":${ComponentType.MediaGallery}`));
 assert.ok(!json.includes(`"type":${ComponentType.Thumbnail}`));
});

test('a pick on an embed chain answers with embeds and keeps the older link', async () => {
 const edits: Sent[] = [];
 const state = { token: 'btn', app: 'a1', message: 'm1', users: [packUserId(target)] };
 const plugin = {
  getRoute: route,
  t: async () => pickerT,
  counts: noCounts,
  gifs: { get: async () => ({}) },
  getInteractionAPI: async () => ({}),
  client: {
   getBaseAPI: () => ({
    interactions: { deferMessageUpdate: async () => undefined },
    webhooks: {
     getMessage: async () => ({
      id: 'm1',
      flags: 0,
      embeds: [{ description: 'old' }],
      components: [],
      interaction_metadata: { user: { id: author } },
     }),
     editMessage: async (_app: string, _token: string, _id: string, body: Sent) => {
      edits.push(body);
      return { id: 'm1' };
     },
     deleteMessage: async () => undefined,
    },
   }),
   cache: {
    cachePub: {
     get: async (key: string) => (key === 'rp:pick:p1' ? JSON.stringify(state) : null),
     set: async () => undefined,
    },
   },
   db: {
    client: {
     rPSetting: { findFirst: async () => null },
     rPBlock: { findMany: async () => [] },
    },
   },
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as Real;

 await engine.handlePick(
  {
   id: 'i2',
   token: 'sel',
   application_id: 'a1',
   guild_id: 'g1',
   member: { user: { id: target } },
   message: { id: 'p1' },
  },
  'hug',
 );

 const [body] = edits;

 assert.equal((body.flags ?? 0) & MessageFlags.IsComponentsV2, 0);
 assert.deepEqual(
  body.embeds?.map((e) => e.description),
  [`<@${target}> hugs <@${author}>`, 'old'],
 );
});

test('a slash action renders the saved design with its placeholders and live buttons', async () => {
 const sent: Sent[] = [];
 const basePlugin = slashPlugin(sent, {
  gifSize: 'Thumbnail',
  legacy: false,
  editReplies: true,
  components: 'rp design',
 });
 const design = [
  {
   type: ComponentType.Container,
   components: [
    { type: ComponentType.TextDisplay, content: '{{action}} | {{displayname}} | {{source}}' },
    {
     type: ComponentType.ActionRow,
     components: [
      { type: ComponentType.Button, style: ButtonStyle.Secondary, label: 'a', custom_id: 'rp/slot1' },
      { type: ComponentType.Button, style: ButtonStyle.Secondary, label: 'b', custom_id: 'rp/more' },
     ],
    },
   ],
  },
 ];
 const plugin = {
  ...basePlugin,
  client: {
   ...basePlugin.client,
   cache: { ...basePlugin.client.cache, guilds: { get: async () => ({ name: 'Guild' }) } },
   db: {
    client: {
     ...basePlugin.client.db.client,
     customComponents: { findFirst: async () => ({ components: design }) },
    },
   },
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as {
  handleCommand: (cmd: unknown) => Promise<void>;
 };

 await engine.handleCommand({ ...slash, member: { user: { id: author, username: 'aya' } } });

 const json = JSON.stringify(sent[0].components);

 assert.ok((sent[0].flags ?? 0) & MessageFlags.IsComponentsV2);
 assert.ok(json.includes(`<@${author}> hugs <@${target}> | aya | Show`));
 assert.ok(json.includes(gifUrl));
 assert.ok(!json.includes('"rp/slot1"'));
 assert.ok(!json.includes('"rp/more"'));
 assert.ok(json.includes('"custom_id":"rp/more_'));
});

test('a design shows the count sentence for the action it renders', async () => {
 const sent: Sent[] = [];
 const basePlugin = slashPlugin(sent, {
  gifSize: 'Thumbnail',
  legacy: false,
  editReplies: true,
  components: 'rp design',
 });
 const recorded: unknown[][] = [];
 const plugin = {
  ...basePlugin,
  t: async () => ({ ...pickerT, interactions: { hug: { ...pickerT.interactions.hug, counted: () => 'hugged' } } }),
  counts: {
   record: async (...args: unknown[]) => {
    recorded.push(args);
    return [{ targetId: target, total: 3, mine: 2 }];
   },
   describe: (_t: unknown, line: { total: number; mine: number }, done: string) =>
    `has been ${done} ${line.total} times, ${line.mine} by author`,
  },
  client: {
   ...basePlugin.client,
   cache: { ...basePlugin.client.cache, guilds: { get: async () => ({ name: 'Guild' }) } },
   db: {
    client: {
     ...basePlugin.client.db.client,
     customComponents: {
      findFirst: async () => ({
       components: [{ type: ComponentType.TextDisplay, content: '{{count}}' }],
      }),
     },
    },
   },
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as {
  handleCommand: (cmd: unknown) => Promise<void>;
 };

 await engine.handleCommand({ ...slash, member: { user: { id: author, username: 'aya' } } });

 assert.deepEqual(recorded, [['hug', author, [target]]]);
 assert.ok(JSON.stringify(sent[0].components).includes('has been hugged 3 times, 2 by author'));
});

test('a design stored by id renders that design even when the stored name is stale', async () => {
 const sent: Sent[] = [];
 const basePlugin = slashPlugin(sent, {
  gifSize: 'Thumbnail',
  legacy: false,
  editReplies: true,
  components: 'design A',
  componentsId: new Prisma.Decimal(2),
 });
 const designs = [
  {
   id: '1',
   name: 'design A',
   components: [{ type: ComponentType.TextDisplay, content: 'from A' }],
  },
  {
   id: '2',
   name: 'design B',
   components: [{ type: ComponentType.TextDisplay, content: 'from B' }],
  },
 ];
 const plugin = {
  ...basePlugin,
  client: {
   ...basePlugin.client,
   cache: { ...basePlugin.client.cache, guilds: { get: async () => ({ name: 'Guild' }) } },
   db: {
    client: {
     ...basePlugin.client.db.client,
     customComponents: {
      findFirst: async ({ where }: { where: { id?: string; name?: string } }) =>
       designs.find((d) => (where.id ? d.id === where.id : d.name === where.name)) ?? null,
     },
    },
   },
  },
 };
 const engine = new RPEngine(plugin as unknown as RPPlugin) as unknown as {
  handleCommand: (cmd: unknown) => Promise<void>;
 };

 await engine.handleCommand({ ...slash, member: { user: { id: author, username: 'aya' } } });

 const json = JSON.stringify(sent[0].components);
 assert.ok(json.includes('from B'));
 assert.ok(!json.includes('from A'));
});

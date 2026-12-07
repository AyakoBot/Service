import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';
import { DiscordAPIError } from '@discordjs/rest';
import { SuggestionStatus } from '@ayako/database';
import { PermissionFlagsBits, RESTJSONErrorCodes } from 'discord-api-types/v10';

import type { EmoteSet } from '../../../Classes/EmojiRegistry.js';
import base from '../../../Languages/en-GB.json' with { type: 'json' };
import { refusal } from '../../../Util/bridgeRefusal.js';
import createTranslator from '../../../Util/translator.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import SuggestionsPlugin from '../Plugin.js';

import Suggestion, { DashboardSuggestionGuild } from './Suggestion.js';

const G = DashboardSuggestionGuild;
const AUTHOR = '500';
const CHANNEL = '20';

const emotes = new Proxy({}, { get: () => ({ name: 'icon', id: '1' }) }) as unknown as EmoteSet;
const t = { ...createTranslator(en), base: createTranslator(base) };
const link = `https://discord.com/channels/${G}/${CHANNEL}/m1`;

enum DmFailure {
 Open = 'open',
 Send = 'send',
 Throw = 'throw',
}

const stored = {
 guild: G,
 message: 'm1',
 channel: CHANNEL,
 author: AUTHOR,
 authorName: null,
 anon: false,
 content: 'Let me pick colours',
 media: [],
 upvoted: [],
 downvoted: [],
 status: SuggestionStatus.Open,
 reason: null,
 tldr: null,
 design: null,
};

const makePlugin = (
 opts: {
  settings?: Record<string, unknown> | null;
  memberError?: Error;
  roles?: string[];
  postFails?: boolean;
  live?: boolean;
  dmFails?: DmFailure;
  localeFails?: boolean;
  findFails?: Error;
  registerFails?: Error;
 } = {},
) => {
 const calls: Record<string, unknown[]> = {
  findFirst: [],
  createMessage: [],
  create: [],
  ensure: [],
  createDM: [],
  createDirectMessage: [],
  update: [],
  nonFatal: [],
  getAPI: [],
 };

 const settings =
  opts.settings === null
   ? null
   : {
      id: 's1',
      guild: G,
      active: true,
      channel: CHANNEL,
      anonSuggestion: false,
      noSendUsers: [],
      noSendRoles: [],
      pingRoles: [],
      pingUsers: [],
      approverRoles: [],
      deleteApproved: false,
      deleteApprovedAfter: 0,
      deleteDenied: false,
      deleteDeniedAfter: 0,
      botToken: null,
      ...opts.settings,
     };

 const api = {
  botId: 'bot',
  guilds: {
   getMember: async () =>
    opts.memberError
     ? new RequestHandlerError({ guildId: G }, 'failed').setError(opts.memberError)
     : { user_id: AUTHOR, roles: opts.roles ?? [] },
  },
  users: {
   createDM: async (userId: string) => {
    calls.createDM.push(userId);
    if (opts.dmFails === DmFailure.Throw) throw new Error('socket hang up');
    return opts.dmFails === DmFailure.Open
     ? new RequestHandlerError({ guildId: G }, 'Cannot open DM')
     : { id: 'dm1' };
   },
  },
  channels: {
   createDirectMessage: async (channelId: string, body: unknown) => {
    calls.createDirectMessage.push([channelId, body]);
    return opts.dmFails === DmFailure.Send
     ? new RequestHandlerError({ guildId: G }, 'Cannot send messages to this user')
     : { id: 'd1' };
   },
   createMessage: async (channelId: string, body: unknown, meta: unknown) => {
    calls.createMessage.push([channelId, body, meta]);
    return opts.postFails
     ? new RequestHandlerError({ guildId: G }, 'Missing Access')
     : { id: 'm1' };
   },
  },
 };

 const client = {
  getBaseAPI: () => ({ interactions: { updateMessage: async () => undefined } }),
  cache: {
   on: () => undefined,
   guilds: { get: async () => null },
   users: { get: async (id: string) => ({ id, username: 'lars' }) },
  },
  emojis: {
   ensure: async (a: unknown) => {
    calls.ensure.push(a);
   },
   for: () => emotes,
  },
  db: {
   client: {
    suggestionSetting: {
     findFirst: async (args: unknown) => {
      calls.findFirst.push(args);
      if (opts.findFails) throw opts.findFails;
      return settings;
     },
    },
    suggestion: {
     create: async (args: { data: unknown }) => {
      calls.create.push(args.data);
      if (opts.registerFails) throw opts.registerFails;
      return args.data;
     },
     findUnique: async () => stored,
     update: async (args: { data: Record<string, unknown> }) => {
      calls.update.push(args.data);
      return { ...stored, ...args.data };
     },
    },
   },
  },
 };

 const plugin = Object.assign(new SuggestionsPlugin(client as never), {
  client,
  isLiveFor: (guildId: string) => guildId === G && opts.live !== false,
  getAPI: async (...args: unknown[]) => {
   calls.getAPI.push(args);
   return api;
  },
  getRoute: (name: string, ...args: string[]) => [name, ...args].join('_'),
  t: async (guildId: unknown) => {
   if (opts.localeFails && guildId) throw new Error('lookup failed');
   return t;
  },
  nonFatalError: (error: unknown, context: string) => {
   calls.nonFatal.push([error, context]);
  },
 }) as unknown as SuggestionsPlugin;

 return { plugin, calls, api, settings: settings as never };
};

type Draft = Partial<{ content: string; pluginName: string }>;

const draft = (over: Draft = {}) => ({
 authorId: AUTHOR,
 content: 'Let me pick colours',
 pluginName: 'Welcome',
 ...over,
});

const file = (plugin: SuggestionsPlugin, over: Draft = {}) =>
 plugin.fileDashboardSuggestion(draft(over));

const check = (plugin: SuggestionsPlugin, over: Draft = {}) =>
 plugin.checkDashboardSuggestion(draft(over));

const text = (node: unknown): string => JSON.stringify(node);

const discordError = (code: number, status: number) =>
 new DiscordAPIError({ code, message: 'error' }, code, status, 'GET', 'https://discord.test', {
  body: undefined,
  files: undefined,
 });

const wroteNothing = (calls: Record<string, unknown[]>) => {
 assert.equal(calls.ensure.length, 0);
 assert.equal(calls.createMessage.length, 0);
 assert.equal(calls.create.length, 0);
 assert.equal(calls.createDM.length, 0);
};

const notMember = refusal(404, 'Not a member', "Join Ayako's support server to send a suggestion.");
const tryAgain = refusal(422, 'Try again', 'This could not be checked. Try again later.');
const cannotSend = refusal(403, 'Cannot send', 'You are not allowed to send suggestions.');
const suggestionsOff = refusal(404, 'Suggestions are off', 'Suggestions are turned off.');

test('the check shows what filing will do and writes nothing', async () => {
 const { plugin, calls } = makePlugin();

 assert.deepEqual(await check(plugin, { content: '  Let me pick colours  ' }), {
  title: 'Send Suggestion',
  rows: [
   { label: 'About', value: 'Welcome' },
   { label: 'Suggestion', value: 'Let me pick colours' },
  ],
  consequences: [
   "It is posted in the suggestions channel of Ayako's support server.",
   'Your account is shown as its author.',
  ],
  channels: [],
 });
 wroteNothing(calls);
});

test('the check cuts the suggestion row to 300 characters without half an emoji', async () => {
 const { plugin } = makePlugin();

 const long = (await check(plugin, { content: 'x'.repeat(1000) })).rows[1].value;
 assert.equal(long, 'x'.repeat(300));

 const emoji = (await check(plugin, { content: `x${'\u{1F600}'.repeat(400)}` })).rows[1].value;
 assert.ok(emoji.isWellFormed());
 assert.equal(emoji.length, 299);
});

test('the check names anonymity and the DM when the system has them on', async () => {
 const { plugin, calls } = makePlugin({ settings: { anonSuggestion: true, dmAuthor: true } });

 assert.deepEqual((await check(plugin)).consequences, [
  "It is posted in the suggestions channel of Ayako's support server.",
  'The post hides your name from members.',
  'You get a DM when it is posted, accepted or rejected.',
 ]);
 wroteNothing(calls);
});

test('refuses an author who is not in the support server and posts nothing', async () => {
 for (const run of [check, file]) {
  const { plugin, calls } = makePlugin({
   memberError: discordError(RESTJSONErrorCodes.UnknownMember, 404),
  });

  await assert.rejects(run(plugin), notMember);
  wroteNothing(calls);
 }
});

test('any other member lookup failure asks to try again and posts nothing', async () => {
 for (const run of [check, file]) {
  for (const memberError of [
   discordError(RESTJSONErrorCodes.MissingAccess, 403),
   new Error('socket hang up'),
  ]) {
   const { plugin, calls } = makePlugin({ memberError });

   await assert.rejects(run(plugin), tryAgain);
   wroteNothing(calls);
  }
 }
});

test('refuses an author listed in noSendUsers', async () => {
 for (const run of [check, file]) {
  const { plugin, calls } = makePlugin({ settings: { noSendUsers: [AUTHOR] } });

  await assert.rejects(run(plugin), cannotSend);
  wroteNothing(calls);
 }
});

test('refuses an author holding a noSendRoles role', async () => {
 for (const run of [check, file]) {
  const { plugin, calls } = makePlugin({ settings: { noSendRoles: ['r1'] }, roles: ['r1'] });

  await assert.rejects(run(plugin), cannotSend);
  wroteNothing(calls);
 }
});

test('refuses when the support server has no active system with a channel', async () => {
 for (const run of [check, file]) {
  const { plugin, calls } = makePlugin({ settings: null });

  await assert.rejects(run(plugin), suggestionsOff);
  assert.deepEqual(calls.findFirst, [
   { where: { guild: G, active: true, channel: { not: null } } },
  ]);
  wroteNothing(calls);
 }
});

test('refuses when suggestions are not live for the support server', async () => {
 for (const run of [check, file]) {
  const { plugin, calls } = makePlugin({ live: false });

  await assert.rejects(run(plugin), suggestionsOff);
  assert.equal(calls.findFirst.length, 0);
  wroteNothing(calls);
 }
});

test('a failed language lookup still refuses with a sentence', async () => {
 for (const run of [check, file]) {
  const { plugin, calls } = makePlugin({ localeFails: true, live: false });

  await assert.rejects(run(plugin), suggestionsOff);
  wroteNothing(calls);
 }
});

test('refuses empty, whitespace or oversized input', async () => {
 for (const run of [check, file]) {
  const { plugin, calls } = makePlugin();

  await assert.rejects(run(plugin, { content: '   ' }), refusal(422, 'Invalid content'));
  await assert.rejects(run(plugin, { content: 'x'.repeat(1001) }), refusal(422, 'Invalid content'));
  await assert.rejects(run(plugin, { pluginName: '' }), refusal(422, 'Invalid plugin name'));
  await assert.rejects(
   run(plugin, { pluginName: 'x'.repeat(101) }),
   refusal(422, 'Invalid plugin name'),
  );
  wroteNothing(calls);
 }
});

test('the plugin method files what Suggestion.fileForDashboard files', async () => {
 const viaPlugin = makePlugin();
 const viaClass = makePlugin();

 assert.deepEqual(
  await file(viaPlugin.plugin),
  await Suggestion.fileForDashboard(viaClass.plugin, draft()),
 );
 assert.deepEqual(viaPlugin.calls.createMessage, viaClass.calls.createMessage);
 assert.deepEqual(viaPlugin.calls.create, viaClass.calls.create);
});

test('posts once with the plugin name and text and registers the author', async () => {
 const { plugin, calls, api } = makePlugin();

 const result = await file(plugin, { content: '  Let me pick colours  ' });

 const content = '**Welcome**: Let me pick colours';
 assert.deepEqual(result, { messageId: 'm1' });
 assert.deepEqual(calls.ensure, [api]);
 assert.equal(calls.createMessage.length, 1);

 const [channelId, body, meta] = calls.createMessage[0] as [string, unknown, unknown];
 assert.equal(channelId, CHANNEL);
 assert.ok(text(body).includes(content));
 assert.deepEqual(meta, { origin: 'Suggestions', reason: 'Suggestion by lars' });

 assert.deepEqual(calls.create, [
  {
   channel: CHANNEL,
   author: AUTHOR,
   content,
   media: [],
   anon: false,
   guild: G,
   message: 'm1',
   design: undefined,
  },
 ]);
});

test('anon follows anonSuggestion', async () => {
 const { plugin, calls } = makePlugin({ settings: { anonSuggestion: true } });

 await file(plugin);

 assert.equal((calls.create[0] as { anon: boolean }).anon, true);
});

test('a failed post becomes a 502 and registers nothing', async () => {
 const { plugin, calls } = makePlugin({ postFails: true });

 await assert.rejects(file(plugin), refusal(502, 'Could not post'));
 assert.equal(calls.create.length, 0);
});

test('a database failure before posting asks to try again and posts nothing', async () => {
 const findFails = new Error("Can't reach database server at `postgres:5432`");
 const { plugin, calls } = makePlugin({ findFails });

 await assert.rejects(file(plugin), tryAgain);
 wroteNothing(calls);
 assert.deepEqual(calls.nonFatal, [[findFails, 'suggestions.fileForDashboard']]);
});

test('a render failure asks to try again and posts nothing', async () => {
 const { plugin, calls } = makePlugin({ localeFails: true });

 await assert.rejects(file(plugin), tryAgain);
 assert.equal(calls.createMessage.length, 0);
 assert.equal(calls.create.length, 0);
 assert.equal(calls.nonFatal.length, 1);
});

test('a failure after posting keeps the original error', async () => {
 const registerFails = new Error('Unique constraint failed on the fields: (`message`)');
 const { plugin, calls } = makePlugin({ registerFails });

 await assert.rejects(file(plugin), (error) => error === registerFails);
 assert.equal(calls.createMessage.length, 1);
 assert.equal(calls.nonFatal.length, 0);
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

const verdict = (reason?: string) =>
 ({
  id: 'i1',
  token: 'tok',
  application_id: 'bot',
  guild_id: G,
  member: { user: { id: 'mod' }, roles: [], permissions: String(PermissionFlagsBits.ManageGuild) },
  message: { id: 'm1', channel_id: CHANNEL },
  data: {
   custom_id: 'x',
   components: reason
    ? [{ type: 1, components: [{ type: 4, custom_id: 'reason', value: reason }] }]
    : [],
  },
 }) as never;

const dmBody = (content: string) => ['dm1', { content, allowed_mentions: { parse: [] } }];

test('sends no DM on post or verdict while dmAuthor is off', async () => {
 const { plugin, calls, settings } = makePlugin();

 await file(plugin);
 await new Suggestion(plugin, 'm1', settings).accept(verdict('Planned'));
 await new Suggestion(plugin, 'm1', settings).deny(verdict());
 await flush();

 assert.equal(calls.createDM.length, 0);
 assert.equal(calls.createDirectMessage.length, 0);
});

test('DMs the author a link to the posted suggestion once', async () => {
 const { plugin, calls } = makePlugin({ settings: { dmAuthor: true } });

 await file(plugin);
 await flush();

 assert.deepEqual(calls.createDM, [AUTHOR]);
 assert.deepEqual(calls.createDirectMessage, [dmBody(t.dm.posted({ link }))]);
});

test('DMs the author once on accept with the verdict reason', async () => {
 const { plugin, calls, settings } = makePlugin({
  settings: { dmAuthor: true, botToken: 'cipher' },
 });

 await new Suggestion(plugin, 'm1', settings).accept(verdict('Planned'));

 assert.deepEqual(calls.createDM, [AUTHOR]);
 assert.deepEqual(calls.createDirectMessage, [
  dmBody(`${t.dm.accepted({ link })}\n${t.base.t.Reason()}: Planned`),
 ]);
 assert.deepEqual(calls.getAPI.at(-1), [G, 'cipher']);
});

test('DMs the author once on reject without a reason line when none was given', async () => {
 const { plugin, calls, settings } = makePlugin({ settings: { dmAuthor: true } });

 await new Suggestion(plugin, 'm1', settings).deny(verdict());

 assert.deepEqual(calls.createDM, [AUTHOR]);
 assert.deepEqual(calls.createDirectMessage, [dmBody(t.dm.rejected({ link }))]);
});

test('a long verdict reason is cut to fit one message', async () => {
 const { plugin, calls, settings } = makePlugin({ settings: { dmAuthor: true } });

 await new Suggestion(plugin, 'm1', settings).deny(verdict('x'.repeat(2000)));

 const [, body] = calls.createDirectMessage[0] as [string, { content: string }];
 assert.equal(body.content.length, 2000);
 assert.ok(body.content.startsWith(t.dm.rejected({ link })));
});

test('the cut never leaves half an emoji', async () => {
 const { plugin, calls, settings } = makePlugin({ settings: { dmAuthor: true } });

 await new Suggestion(plugin, 'm1', settings).deny(verdict(`x${'\u{1F600}'.repeat(1000)}`));

 const [, body] = calls.createDirectMessage[0] as [string, { content: string }];
 assert.ok(body.content.isWellFormed());
});

test('a failed DM leaves the post and the verdict unchanged', async () => {
 for (const dmFails of Object.values(DmFailure)) {
  const { plugin, calls, settings } = makePlugin({ settings: { dmAuthor: true }, dmFails });

  assert.deepEqual(await file(plugin), { messageId: 'm1' });
  await flush();
  assert.equal(calls.create.length, 1);

  const accepted = await new Suggestion(plugin, 'm1', settings).accept(verdict('Planned'));
  assert.equal(accepted.status, SuggestionStatus.Accepted);
  assert.equal(accepted.reason, 'Planned');

  const rejected = await new Suggestion(plugin, 'm1', settings).deny(verdict());
  assert.equal(rejected.status, SuggestionStatus.Rejected);

  assert.equal(calls.createDM.length, 3, dmFails);
  assert.equal(calls.nonFatal.length, dmFails === DmFailure.Throw ? 3 : 0, dmFails);
 }
});

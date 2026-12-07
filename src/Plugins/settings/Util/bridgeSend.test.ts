import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';
import {
 AllowedMentionsTypes,
 ChannelType,
 ComponentType,
 MessageFlags,
 OverwriteType,
 PermissionFlagsBits,
} from 'discord-api-types/v10';

import { MessagePlaceholder } from '../../../Util/messagePlaceholders.js';
import { toMediaMarker } from '../../../Util/mediaPlaceholders.js';

import { replyTo } from './bridge.js';
import { sendDesign } from './bridgeSend.js';
import { SettingsLogAction } from './settingsLog.js';

const embedSetting = 'embed-builder';
const componentSetting = 'component-builder';
const G = '1';
const OTHER_G = '2';
const CHANNEL = '10';
const THREAD = '11';
const ORPHAN = '13';
const PRIVATE = '14';
const VOICE = '15';
const MUTED_VOICE = '16';
const MUTED_STAGE = '17';
const LOCKED = '18';
const HIDDEN = '12';
const FOREIGN = '20';
const LOG = '31';

const {
 ViewChannel,
 SendMessages,
 SendMessagesInThreads,
 ManageThreads,
 ManageWebhooks,
 MentionEveryone,
 Administrator,
 Connect,
} = PermissionFlagsBits;

const keyText = new Proxy({}, { get: (_target, key) => () => String(key) });
const t = {
 errors: keyText,
 log: keyText,
 base: { errors: keyText, permissions: { perms: keyText } },
};

const tree = [{ type: ComponentType.TextDisplay, content: 'hello {{user}}' }];
const embed = { title: 'Hi {{user}}' };
const none = { parse: [] };
const users = { parse: [AllowedMentionsTypes.User] };

const link = (guild: string, channel: string, message: string) =>
 `https://discord.com/channels/${guild}/${channel}/${message}`;

const makeFake = (
 opts: {
  hooks?: unknown[];
  refuse?: string[];
  evictGuild?: boolean;
  evictRoles?: boolean;
  botRoles?: string[];
  logChannel?: boolean;
 } = {},
) => {
 const calls: unknown[][] = [];
 const refuse = new Set(opts.refuse ?? []);
 const answer = (name: string, value: unknown) =>
  refuse.has(name) ? new RequestHandlerError({ guildId: G }, 'refused') : value;
 const record =
  (name: string, value: (...args: unknown[]) => unknown) =>
  async (...args: unknown[]) => {
   calls.push([name, ...args.slice(0, -1)]);
   return answer(name, value(...args));
  };

 const messages: Record<string, Record<string, unknown>> = {
  '500': { id: '500', channel_id: CHANNEL, author_id: 'bot', flags: 0 },
  '501': { id: '501', channel_id: CHANNEL, author_id: 'bot', flags: MessageFlags.IsComponentsV2 },
  '502': { id: '502', channel_id: CHANNEL, author_id: 'someone', flags: 0 },
  '503': { id: '503', channel_id: CHANNEL, author_id: 'w1', webhook_id: 'w1', flags: 0 },
  '504': { id: '504', channel_id: CHANNEL, author_id: 'w2', webhook_id: 'w2', flags: 0 },
  '505': {
   id: '505',
   channel_id: CHANNEL,
   author_id: 'w1',
   webhook_id: 'w1',
   flags: MessageFlags.IsComponentsV2,
  },
 };

 const api = {
  botId: 'bot',
  channels: {
   createMessage: record('createMessage', (channelId) => ({ id: 'm1', channel_id: channelId })),
   editMessage: record('editMessage', (channelId, id) => ({ id, channel_id: channelId })),
   getMessage: record(
    'getMessage',
    (_channelId, id) =>
     messages[id as string] ?? new RequestHandlerError({ guildId: G }, 'Unknown Message'),
   ),
   getWebhooks: record(
    'getWebhooks',
    () =>
     opts.hooks ?? [
      { id: 'w2', token: 'tk2', application_id: 'other' },
      { id: 'w1', token: 'tk1', application_id: 'bot' },
     ],
   ),
   createWebhook: record('createWebhook', () => ({ id: 'wn', token: 'tkn' })),
  },
  guilds: {
   getMember: record('getMember', (_guildId, userId) => {
    const roles = fetchable[userId as string];
    if (!roles) return new RequestHandlerError({ guildId: G }, 'Unknown Member');
    memberRoles[userId as string] = roles;
    return { user_id: userId, roles };
   }),
  },
  webhooks: {
   executeWait: record('executeWait', () => ({ id: 'm1', channel_id: CHANNEL })),
   editMessage: record('webhookEditMessage', (_id, _token, id) => ({ id, channel_id: CHANNEL })),
  },
 };

 const role = (id: string, permissions: bigint) => ({ id, permissions: String(permissions) });
 const roles = [
  role(G, ViewChannel),
  role('send', SendMessages),
  role('hooks', SendMessages | ManageWebhooks),
  role('mention', SendMessages | MentionEveryone),
  role('admin', Administrator),
  role('threads', SendMessagesInThreads),
  role('modthreads', SendMessagesInThreads | ManageThreads),
 ];
 const memberRoles: Record<string, string[]> = {
  owner: [],
  viewer: [],
  sender: ['send'],
  hooker: ['hooks'],
  mentioner: ['mention'],
  admin: ['admin'],
  threader: ['threads'],
  insider: ['threads'],
  modthreads: ['modthreads'],
  bot: opts.botRoles ?? ['hooks'],
 };
 const fetchable: Record<string, string[]> = { late: ['send'] };
 const channels: Record<string, Record<string, unknown>> = {
  [CHANNEL]: { id: CHANNEL, guild_id: G, permission_overwrites: [] },
  [HIDDEN]: {
   id: HIDDEN,
   guild_id: G,
   permission_overwrites: [
    { id: G, type: OverwriteType.Role, allow: '0', deny: String(ViewChannel) },
   ],
  },
  [FOREIGN]: { id: FOREIGN, guild_id: OTHER_G, permission_overwrites: [] },
  [VOICE]: {
   id: VOICE,
   guild_id: G,
   type: ChannelType.GuildVoice,
   permission_overwrites: [{ id: G, type: OverwriteType.Role, allow: String(Connect), deny: '0' }],
  },
  [MUTED_VOICE]: {
   id: MUTED_VOICE,
   guild_id: G,
   type: ChannelType.GuildVoice,
   permission_overwrites: [{ id: G, type: OverwriteType.Role, allow: '0', deny: String(Connect) }],
  },
  [MUTED_STAGE]: {
   id: MUTED_STAGE,
   guild_id: G,
   type: ChannelType.GuildStageVoice,
   permission_overwrites: [{ id: G, type: OverwriteType.Role, allow: '0', deny: String(Connect) }],
  },
 };
 const threads: Record<string, Record<string, unknown>> = {
  [THREAD]: { id: THREAD, guild_id: G, parent_id: CHANNEL, type: ChannelType.PublicThread },
  [PRIVATE]: { id: PRIVATE, guild_id: G, parent_id: CHANNEL, type: ChannelType.PrivateThread },
  [ORPHAN]: { id: ORPHAN, guild_id: G, parent_id: '98', type: ChannelType.PublicThread },
  [LOCKED]: {
   id: LOCKED,
   guild_id: G,
   parent_id: CHANNEL,
   type: ChannelType.PublicThread,
   thread_metadata: { locked: true, archived: false },
  },
 };

 const cache = {
  channels: { get: async (id: string) => channels[id] ?? null },
  threads: { get: async (id: string) => threads[id] ?? null },
  guilds: {
   get: async (id: string) => (id === G && !opts.evictGuild ? { id: G, owner_id: 'owner' } : null),
  },
  roles: { getAll: async (id: string) => (id === G && !opts.evictRoles ? roles : []) },
  members: {
   get: async (guildId: string, userId: string) =>
    guildId === G && memberRoles[userId]
     ? { user_id: userId, roles: memberRoles[userId], communication_disabled_until: null }
     : null,
  },
 };

 const live = (settingName: string, extra: Record<string, unknown> = {}) => ({
  settingName,
  isLiveFor: (guildId: string) => guildId === G,
  t: async () => t,
  getAPI: async () => api,
  ...extra,
 });
 const plugins = [
  live(embedSetting),
  live(componentSetting, { bindings: { claims: () => false } }),
  live('welcome'),
 ];

 const logs: unknown[][] = [];
 const logApi = {
  channels: {
   createMessage: async (...args: unknown[]) => {
    logs.push(args.slice(0, -1));
    return { id: 'l1' };
   },
  },
 };

 const fake = {
  client: {
   plugins,
   cache,
   db: {
    client: {
     settingsLogSetting: {
      findFirst: async () => (opts.logChannel ? { guild: G, channel: LOG } : null),
     },
    },
   },
  },
  getAPI: async () => logApi,
  t: async () => t,
  nonFatalError: () => undefined,
  resolveSchema: (setting: string) => {
   const plugin = plugins.find((p) => p.settingName === setting);
   return plugin ? { plugin, schema: {} } : null;
  },
 } as never;

 return { fake, calls, logs };
};

type Args = Parameters<typeof sendDesign>[0];

const send = (fake: never, args: Partial<Args> & Pick<Args, 'target'>) =>
 sendDesign.call(fake, {
  guildId: G,
  userId: 'sender',
  setting: embedSetting,
  json: embed,
  ...args,
 } as Args);

const toChannel = (channelId = CHANNEL) => ({ kind: 'channel', channelId }) as Args['target'];
const toWebhook = (channelId = CHANNEL, extra = {}) =>
 ({ kind: 'webhook', channelId, ...extra }) as Args['target'];
const toEdit = (messageLink: string) => ({ kind: 'edit', messageLink }) as Args['target'];

const refused = (status: number, error?: string) => (e: unknown) => {
 const { status: s, message } = e as { status: number; message: string };
 assert.equal(s, status);
 if (error !== undefined) assert.equal(message, error);
 return true;
};

test('a channel send posts the embed as the bot and replies with the message', async () => {
 const { fake, calls } = makeFake();
 assert.deepEqual(await send(fake, { target: toChannel() }), {
  channelId: CHANNEL,
  messageId: 'm1',
 });
 assert.deepEqual(calls, [['createMessage', CHANNEL, { embeds: [embed], allowed_mentions: none }]]);
});

test('an empty embed sends text alone, and nothing at all is a 422', async () => {
 const { fake, calls } = makeFake();
 await send(fake, { json: {}, content: 'Hi {{user}}', target: toChannel() });
 assert.deepEqual(calls, [
  ['createMessage', CHANNEL, { content: 'Hi {{user}}', embeds: [], allowed_mentions: none }],
 ]);

 await assert.rejects(
  send(fake, { json: {}, content: '  ', target: toChannel() }),
  refused(422, 'Add some content or text before sending'),
 );
 await assert.rejects(
  send(fake, { json: {}, target: toChannel() }),
  refused(422, 'Add some content or text before sending'),
 );
 assert.equal(calls.length, 1);
});

test('text and a sendable embed go out together', async () => {
 const { fake, calls } = makeFake();
 await send(fake, { content: 'Hey', target: toChannel() });
 assert.deepEqual(calls[0][2], { content: 'Hey', embeds: [embed], allowed_mentions: none });
});

test('media placeholders are sent encoded, text placeholders as typed', async () => {
 const { fake, calls } = makeFake();
 await send(fake, {
  json: { description: '{{user}}', image: { url: `{{${MessagePlaceholder.UserAvatar}}}` } },
  target: toChannel(),
 });
 assert.deepEqual((calls[0][2] as { embeds: unknown[] }).embeds, [
  { description: '{{user}}', image: { url: toMediaMarker(MessagePlaceholder.UserAvatar) } },
 ]);
});

test('components send with the V2 flag only and refuse text or an empty tree', async () => {
 const { fake, calls } = makeFake();
 await send(fake, { setting: componentSetting, json: tree, target: toChannel() });
 await send(fake, { setting: componentSetting, json: tree, content: ' ', target: toChannel() });
 assert.deepEqual(calls, [
  [
   'createMessage',
   CHANNEL,
   { components: tree, flags: MessageFlags.IsComponentsV2, allowed_mentions: none },
  ],
  [
   'createMessage',
   CHANNEL,
   { components: tree, flags: MessageFlags.IsComponentsV2, allowed_mentions: none },
  ],
 ]);

 await assert.rejects(
  send(fake, { setting: componentSetting, json: tree, content: 'x', target: toChannel() }),
  refused(422, 'Text cannot be sent with Components V2'),
 );
 await assert.rejects(
  send(fake, { setting: componentSetting, json: [], target: toChannel() }),
  refused(422),
 );
 assert.equal(calls.length, 2);
});

test('an invalid design or a non-builder setting is refused before sending', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(
  send(fake, { json: { author: {} }, target: toChannel() }),
  refused(422, 'invalidJson'),
 );
 await assert.rejects(
  send(fake, { setting: 'welcome', target: toChannel() }),
  refused(404, 'Unknown setting'),
 );
 await assert.rejects(send(fake, { guildId: OTHER_G, target: toChannel() }), refused(404));
 assert.equal(calls.length, 0);
});

test('user mentions are allowed only with Mention Everyone, roles and everyone never', async () => {
 const { fake, calls } = makeFake();
 await send(fake, { userId: 'mentioner', target: toChannel() });
 await send(fake, { userId: 'sender', target: toChannel() });
 assert.deepEqual(
  calls.map((call) => (call[2] as { allowed_mentions: unknown }).allowed_mentions),
  [users, none],
 );
});

test('the guild owner and an Administrator pass every check and get user mentions', async () => {
 for (const userId of ['owner', 'admin']) {
  const { fake, calls } = makeFake();
  await send(fake, { userId, target: toChannel() });
  await send(fake, { userId, target: toChannel(HIDDEN) });
  await send(fake, { userId, target: toWebhook() });
  await send(fake, { userId, target: toEdit(link(G, CHANNEL, '500')) });
  const sent = calls.filter((call) => call[0] !== 'getWebhooks' && call[0] !== 'getMessage');
  assert.equal(sent.length, 4);
  for (const call of sent) {
   assert.deepEqual((call.at(-1) as { allowed_mentions: unknown }).allowed_mentions, users);
  }
 }
});

test('a missing permission is a 403 naming it, before any Discord call', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(
  send(fake, { userId: 'viewer', target: toChannel() }),
  refused(403, 'You need SendMessages in that channel'),
 );
 await assert.rejects(
  send(fake, { userId: 'sender', target: toChannel(HIDDEN) }),
  refused(403, 'You need ViewChannel in that channel'),
 );
 await assert.rejects(
  send(fake, { userId: 'sender', target: toWebhook() }),
  refused(403, 'You need ManageWebhooks in that channel'),
 );
 await assert.rejects(
  send(fake, { userId: 'viewer', target: toEdit(link(G, CHANNEL, '500')) }),
  refused(403, 'You need SendMessages in that channel'),
 );
 assert.equal(calls.length, 0);
});

test('a sender missing from the member cache is fetched once and then sends', async () => {
 const { fake, calls } = makeFake();
 await send(fake, { userId: 'late', target: toChannel() });
 assert.deepEqual(
  calls.map((call) => call.slice(0, 3)),
  [
   ['getMember', G, 'late'],
   ['createMessage', CHANNEL, { embeds: [embed], allowed_mentions: none }],
  ],
 );
});

test('a sender the API cannot fetch either gets the membership 422', async () => {
 const { fake, calls } = makeFake();
 for (const target of [toChannel(), toWebhook(), toEdit(link(G, CHANNEL, '500'))]) {
  await assert.rejects(
   send(fake, { userId: 'ghost', target }),
   refused(422, 'Could not resolve your server membership, try again'),
  );
 }
 assert.deepEqual(
  calls.map((call) => call[0]),
  ['getMember', 'getMember', 'getMember'],
 );
});

test('a bad webhook profile is a 422 before any lookup', async () => {
 const { fake, calls } = makeFake();
 const cases: [Record<string, string>, string][] = [
  [{ username: 'x'.repeat(81) }, 'Webhook names must be 1 to 80 characters'],
  [{ username: 'My Discord news' }, 'Webhook names cannot contain "clyde" or "discord"'],
  [{ username: 'CLYDE' }, 'Webhook names cannot contain "clyde" or "discord"'],
  [{ avatarUrl: 'not a link' }, 'The avatar must be an http or https link'],
  [{ avatarUrl: 'ftp://x.test/a.png' }, 'The avatar must be an http or https link'],
 ];
 for (const [profile, error] of cases) {
  await assert.rejects(
   send(fake, { userId: 'hooker', target: toWebhook(CHANNEL, profile) }),
   refused(422, error),
  );
 }
 assert.equal(calls.length, 0);
 await send(fake, { userId: 'hooker', target: toWebhook(CHANNEL, { username: 'x'.repeat(80) }) });
 assert.equal(calls.filter((call) => call[0] === 'executeWait').length, 1);
});

test('the webhook kind needs the bot to hold Manage Webhooks before any webhook call', async () => {
 const { fake, calls } = makeFake({ botRoles: ['send'] });
 await assert.rejects(
  send(fake, { userId: 'owner', target: toWebhook() }),
  refused(403, 'The bot needs ManageWebhooks in that channel'),
 );
 assert.equal(calls.length, 0);
});

test('a channel outside the guild or not cached is a 404 and nothing is sent', async () => {
 const { fake, calls } = makeFake();
 for (const target of [toChannel(FOREIGN), toChannel('99'), toWebhook(FOREIGN)]) {
  await assert.rejects(send(fake, { userId: 'owner', target }), refused(404, 'Unknown channel'));
 }
 assert.equal(calls.length, 0);
});

test('threads take channel sends but refuse the webhook kind', async () => {
 const { fake, calls } = makeFake();
 await send(fake, { userId: 'threader', target: toChannel(THREAD) });
 assert.equal(calls[0][1], THREAD);
 await assert.rejects(
  send(fake, { userId: 'owner', target: toWebhook(THREAD) }),
  refused(422, 'Webhooks cannot post in threads, pick a channel'),
 );
 assert.equal(calls.length, 1);
});

test('threads need Send Messages in Threads, and Send Messages alone is not enough', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(
  send(fake, { userId: 'sender', target: toChannel(THREAD) }),
  refused(403, 'You need SendMessagesInThreads in that channel'),
 );
 await assert.rejects(
  send(fake, { userId: 'sender', target: toEdit(link(G, THREAD, '500')) }),
  refused(403, 'You need SendMessagesInThreads in that channel'),
 );
 assert.equal(calls.length, 0);
 await send(fake, { userId: 'threader', target: toEdit(link(G, THREAD, '500')) });
 assert.equal(calls.filter((call) => call[0] === 'editMessage').length, 1);
});

test('a private thread needs Manage Threads', async () => {
 const { fake, calls } = makeFake();
 for (const userId of ['threader', 'insider']) {
  await assert.rejects(
   send(fake, { userId, target: toChannel(PRIVATE) }),
   refused(403, 'Sending to a private thread needs Manage Threads'),
  );
 }
 assert.equal(calls.length, 0);
 for (const userId of ['modthreads', 'owner', 'admin']) {
  await send(fake, { userId, target: toChannel(PRIVATE) });
 }
 assert.equal(calls.length, 3);
});

test('a locked thread needs Manage Threads for sends and edits', async () => {
 const { fake, calls } = makeFake();
 for (const target of [toChannel(LOCKED), toEdit(link(G, LOCKED, '500'))]) {
  await assert.rejects(
   send(fake, { userId: 'threader', target }),
   refused(403, 'Sending to a locked thread needs Manage Threads'),
  );
 }
 assert.equal(calls.length, 0);
 for (const userId of ['modthreads', 'owner']) {
  await send(fake, { userId, target: toChannel(LOCKED) });
  await send(fake, { userId, target: toEdit(link(G, LOCKED, '500')) });
 }
 assert.equal(calls.filter((call) => call[0] !== 'getMessage').length, 4);
});

test('voice and stage channels need Connect', async () => {
 const { fake, calls } = makeFake();
 for (const channelId of [MUTED_VOICE, MUTED_STAGE]) {
  await assert.rejects(
   send(fake, { target: toChannel(channelId) }),
   refused(403, 'You need Connect in that channel'),
  );
 }
 await assert.rejects(
  send(fake, { target: toEdit(link(G, MUTED_VOICE, '500')) }),
  refused(403, 'You need Connect in that channel'),
 );
 assert.equal(calls.length, 0);
 await send(fake, { target: toChannel(VOICE) });
 await send(fake, { userId: 'owner', target: toChannel(MUTED_VOICE) });
 assert.equal(calls.length, 2);
});

test('an unresolvable cache is the membership 422, never a missing permission', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(
  send(fake, { userId: 'owner', target: toChannel(ORPHAN) }),
  refused(422, 'Could not resolve your server membership, try again'),
 );
 for (const [opts, userId] of [
  [{ evictGuild: true }, 'owner'],
  [{ evictGuild: true }, 'sender'],
  [{ evictRoles: true }, 'sender'],
 ] as const) {
  const evicted = makeFake(opts);
  await assert.rejects(
   send(evicted.fake, { userId, target: toChannel() }),
   refused(422, 'Could not resolve your server membership, try again'),
  );
  assert.equal(evicted.calls.length, 0);
 }
 assert.equal(calls.length, 0);
});

test('text over 2000 characters is refused before any Discord call', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(
  send(fake, { content: 'x'.repeat(2001), target: toChannel() }),
  refused(422, 'Text can be at most 2000 characters'),
 );
 assert.equal(calls.length, 0);
 await send(fake, { content: 'x'.repeat(2000), target: toChannel() });
 assert.equal(calls.length, 1);
});

test('a webhook send goes through the bot webhook with the profile and waits', async () => {
 const { fake, calls } = makeFake();
 const target = toWebhook(CHANNEL, { username: 'News', avatarUrl: 'https://x.test/a.png' });
 assert.deepEqual(await send(fake, { userId: 'hooker', target }), {
  channelId: CHANNEL,
  messageId: 'm1',
 });
 await send(fake, { userId: 'hooker', setting: componentSetting, json: tree, target });
 assert.deepEqual(
  calls.filter((call) => call[0] === 'executeWait'),
  [
   [
    'executeWait',
    'w1',
    'tk1',
    {
     embeds: [embed],
     username: 'News',
     avatar_url: 'https://x.test/a.png',
     allowed_mentions: none,
    },
   ],
   [
    'executeWait',
    'w1',
    'tk1',
    {
     components: tree,
     flags: MessageFlags.IsComponentsV2,
     username: 'News',
     avatar_url: 'https://x.test/a.png',
     allowed_mentions: none,
     with_components: true,
    },
   ],
  ],
 );
});

test('a blank webhook profile counts as no profile', async () => {
 const { fake, calls } = makeFake();
 await send(fake, {
  userId: 'hooker',
  target: toWebhook(CHANNEL, { username: '', avatarUrl: '  ' }),
 });
 const body = calls.find((call) => call[0] === 'executeWait')?.[3] as Record<string, unknown>;
 assert.equal(body.username, undefined);
 assert.equal(body.avatar_url, undefined);
});

test('a webhook send creates the bot webhook when none exists', async () => {
 const { fake, calls } = makeFake({ hooks: [{ id: 'w2', token: 'tk2', application_id: 'other' }] });
 await send(fake, { userId: 'hooker', target: toWebhook() });
 assert.deepEqual(
  calls.map((call) => call.slice(0, 2)),
  [
   ['getWebhooks', CHANNEL],
   ['createWebhook', CHANNEL],
   ['executeWait', 'wn'],
  ],
 );
});

test('an edit target outside the guild is a 404 and nothing is read', async () => {
 const { fake, calls } = makeFake();
 for (const messageLink of [
  link(OTHER_G, CHANNEL, '500'),
  link(G, FOREIGN, '500'),
  link(G, '99', '500'),
  'not a link',
 ]) {
  await assert.rejects(
   send(fake, { userId: 'owner', target: toEdit(messageLink) }),
   refused(404, 'Unknown message'),
  );
 }
 assert.equal(calls.length, 0);

 await assert.rejects(
  send(fake, { userId: 'owner', target: toEdit(link(G, CHANNEL, '999')) }),
  refused(404, 'Unknown message'),
 );
});

test('an edit of the bot message replaces it as the bot', async () => {
 const { fake, calls } = makeFake();
 assert.deepEqual(await send(fake, { target: toEdit(link(G, CHANNEL, '500')) }), {
  channelId: CHANNEL,
  messageId: '500',
 });
 await send(fake, { json: {}, content: 'only', target: toEdit(link(G, CHANNEL, '500')) });
 await send(fake, {
  setting: componentSetting,
  json: tree,
  target: toEdit(link(G, CHANNEL, '501')),
 });
 assert.deepEqual(
  calls.filter((call) => call[0] === 'editMessage'),
  [
   ['editMessage', CHANNEL, '500', { content: null, embeds: [embed], allowed_mentions: none }],
   ['editMessage', CHANNEL, '500', { content: 'only', embeds: [], allowed_mentions: none }],
   [
    'editMessage',
    CHANNEL,
    '501',
    {
     components: tree,
     flags: MessageFlags.IsComponentsV2,
     content: null,
     embeds: [],
     allowed_mentions: none,
    },
   ],
  ],
 );
});

test('an edit of a bot webhook message goes through that webhook', async () => {
 const { fake, calls } = makeFake();
 await send(fake, { userId: 'mentioner', target: toEdit(link(G, CHANNEL, '503')) });
 await send(fake, {
  setting: componentSetting,
  json: tree,
  target: toEdit(link(G, CHANNEL, '505')),
 });
 assert.deepEqual(
  calls.filter((call) => call[0] === 'webhookEditMessage'),
  [
   [
    'webhookEditMessage',
    'w1',
    'tk1',
    '503',
    { content: null, embeds: [embed], allowed_mentions: users },
   ],
   [
    'webhookEditMessage',
    'w1',
    'tk1',
    '505',
    {
     components: tree,
     flags: MessageFlags.IsComponentsV2,
     content: null,
     embeds: [],
     allowed_mentions: none,
     with_components: true,
    },
   ],
  ],
 );
});

test('an edit of a message Ayako did not send is a 403', async () => {
 const { fake, calls } = makeFake();
 for (const id of ['502', '504']) {
  await assert.rejects(
   send(fake, { target: toEdit(link(G, CHANNEL, id)) }),
   refused(403, 'That message was not sent by Ayako or its webhook'),
  );
 }
 const tokenless = makeFake({ hooks: [{ id: 'w1', application_id: 'bot' }] });
 await assert.rejects(
  send(tokenless.fake, { target: toEdit(link(G, CHANNEL, '503')) }),
  refused(403, 'That message was not sent by Ayako or its webhook'),
 );
 const edits = [...calls, ...tokenless.calls].filter((call) =>
  ['editMessage', 'webhookEditMessage'].includes(call[0] as string),
 );
 assert.equal(edits.length, 0);
});

test('an edit across the V2 boundary is refused with the builder texts', async () => {
 const { fake, calls } = makeFake();
 await assert.rejects(
  send(fake, { target: toEdit(link(G, CHANNEL, '501')) }),
  refused(422, 'isComponentsV2'),
 );
 await assert.rejects(
  send(fake, {
   setting: componentSetting,
   json: tree,
   target: toEdit(link(G, CHANNEL, '500')),
  }),
  refused(422, 'notComponentsV2'),
 );
 assert.equal(calls.filter((call) => call[0] === 'editMessage').length, 0);
});

test('a Discord refusal on any send or edit is a 502', async () => {
 const cases: [string, Args['target'], string][] = [
  ['createMessage', toChannel(), 'sender'],
  ['executeWait', toWebhook(), 'hooker'],
  ['editMessage', toEdit(link(G, CHANNEL, '500')), 'sender'],
  ['webhookEditMessage', toEdit(link(G, CHANNEL, '503')), 'sender'],
 ];
 for (const [method, target, userId] of cases) {
  const { fake } = makeFake({ refuse: [method] });
  await assert.rejects(send(fake, { userId, target }), refused(502, 'Discord refused the message'));
 }

 const { fake, calls } = makeFake({ hooks: [], refuse: ['createWebhook'] });
 await assert.rejects(
  send(fake, { userId: 'hooker', target: toWebhook() }),
  refused(502, 'Discord refused the message'),
 );
 assert.equal(calls.filter((call) => call[0] === 'executeWait').length, 0);
});

test('the bridge dispatches design.send', async () => {
 const { fake, calls } = makeFake();
 const out = await replyTo.call(
  fake,
  {
   id: 'r1',
   op: 'design.send',
   guildId: G,
   userId: 'sender',
   setting: embedSetting,
   json: embed,
   target: { kind: 'channel', channelId: CHANNEL },
  },
  'r1',
 );
 assert.deepEqual(out, { id: 'r1', ok: true, data: { channelId: CHANNEL, messageId: 'm1' } });
 assert.equal(calls.length, 1);
});

const settled = () => new Promise((resolve) => setImmediate(resolve));
const logged = (action: SettingsLogAction) => [LOG, { content: action, allowed_mentions: none }];

test('a channel or webhook send records one sent entry in the settings log', async () => {
 const { fake, logs } = makeFake({ logChannel: true });
 await send(fake, { target: toChannel() });
 await send(fake, { userId: 'hooker', target: toWebhook() });
 await settled();
 assert.deepEqual(logs, [
  logged(SettingsLogAction.DesignSent),
  logged(SettingsLogAction.DesignSent),
 ]);
});

test('an edit records one edited entry in the settings log', async () => {
 const { fake, logs } = makeFake({ logChannel: true });
 await send(fake, { target: toEdit(link(G, CHANNEL, '500')) });
 await settled();
 assert.deepEqual(logs, [logged(SettingsLogAction.DesignEdited)]);
});

test('a send Discord refuses records nothing in the settings log', async () => {
 const { fake, logs } = makeFake({ logChannel: true, refuse: ['createMessage'] });
 await assert.rejects(send(fake, { target: toChannel() }), refused(502));
 await settled();
 assert.deepEqual(logs, []);
});

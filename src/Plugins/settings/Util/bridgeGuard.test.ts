import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';
import { ChannelType, PermissionFlagsBits } from '@discordjs/core';

import { noSavedDesign } from '../../../Util/savedRef.js';
import { EditorType } from '../EditorType.js';
import type SettingsPlugin from '../Plugin.js';
import { FieldArity, type SettingsField } from '../SettingsSchema.js';

import { BridgeError, checkValue, parseRequest } from './bridgeGuard.js';

const G = '100';
const USER = '500';
const OWNER = '900';
const MANAGE_ROLES = String(PermissionFlagsBits.ManageRoles);
const SNOWFLAKE = '123456789012345678';

const failed = new RequestHandlerError({ guildId: G }, 'missing');

const plugin = (
 o: {
  channels?: Record<string, { guild_id: string; type: ChannelType }>;
  threads?: Record<string, { guild_id: string; type: ChannelType }>;
  member?: { roles: string[] } | null;
  apiMember?: { roles: string[] } | null;
  guild?: { owner_id: string } | null;
 } = {},
) =>
 ({
  client: {
   cache: {
    channels: { get: async (id: string) => o.channels?.[id] ?? null },
    threads: { get: async (id: string) => o.threads?.[id] ?? null },
    roles: {
     getAll: async () => [
      { id: G, position: 0, managed: false, permissions: '0' },
      { id: 'low', position: 1, managed: false, permissions: '0' },
      { id: 'bot', position: 2, managed: true, permissions: '0' },
      { id: 'plain', position: 3, managed: false, permissions: '0' },
      { id: 'mid', position: 5, managed: false, permissions: MANAGE_ROLES },
      { id: 'high', position: 9, managed: false, permissions: MANAGE_ROLES },
     ],
    },
    guilds: { get: async () => (o.guild === undefined ? { owner_id: OWNER } : o.guild) },
    members: { get: async () => (o.member === undefined ? { roles: ['mid'] } : o.member) },
   },
  },
  getAPI: async () => ({
   guilds: {
    get: async () => failed,
    getMember: async () => o.apiMember ?? failed,
   },
  }),
 }) as unknown as SettingsPlugin;

const field = (over: Partial<SettingsField> = {}): SettingsField => ({
 column: 'value',
 editor: EditorType.String,
 label: 'Value',
 ...over,
});

const run = (
 settings: SettingsPlugin,
 f: SettingsField,
 value: unknown,
 extra: { userId?: string; stored?: Record<string, unknown> } = {},
) =>
 checkValue.call(settings, {
  field: f,
  value,
  guildId: G,
  userId: extra.userId ?? USER,
  stored: extra.stored ?? {},
  plugin: settings as never,
 });

const status = async (promise: Promise<unknown>) => {
 try {
  await promise;
  return 0;
 } catch (error) {
  assert.ok(error instanceof BridgeError, String(error));
  return error.status;
 }
};

test('parseRequest refuses non-objects and missing strings', () => {
 for (const raw of [
  null,
  'x',
  1,
  [],
  { id: 'a' },
  { id: 'a', op: 'list', guildId: 1, userId: 'u' },
 ]) {
  assert.throws(
   () => parseRequest(raw),
   (e: unknown) => e instanceof BridgeError && e.status === 400,
  );
 }
});

test('parseRequest refuses an operator object as rowId', () => {
 assert.throws(
  () =>
   parseRequest({
    id: 'a',
    op: 'set',
    guildId: G,
    userId: USER,
    setting: 'x',
    rowId: { not: '1' },
    column: 'c',
    value: 1,
   }),
  (e: unknown) => e instanceof BridgeError && e.status === 400,
 );
});

test('parseRequest refuses an unknown op and accepts check with rowId null', () => {
 assert.throws(() => parseRequest({ id: 'a', op: 'drop', guildId: G, userId: USER }));
 const parsed = parseRequest({
  id: 'a',
  op: 'check',
  guildId: G,
  userId: USER,
  setting: 'x',
  rowId: null,
  changes: [{ column: 'c', value: 1 }],
 });
 assert.equal(parsed.op, 'check');
});

const base = { id: 'a', guildId: G, userId: USER };
const sendTo = (target: unknown, extra: Record<string, unknown> = {}) => ({
 ...base,
 op: 'design.send',
 setting: 'embed-builder',
 json: {},
 target,
 ...extra,
});
const refused = (raw: unknown) =>
 assert.throws(
  () => parseRequest(raw),
  (e: unknown) => e instanceof BridgeError && e.status === 400,
 );

test('parseRequest accepts each design op with its required strings', () => {
 const accepted = [
  { ...base, op: 'design.get', setting: 's', rowId: '1' },
  { ...base, op: 'design.set', setting: 's', rowId: '1', json: {} },
  { ...base, op: 'design.set', setting: 's', rowId: '1', json: [] },
  { ...base, op: 'design.set', setting: 's', rowId: '1', json: null },
  { ...base, op: 'design.usedBy', setting: 's', rowId: '1' },
  sendTo({ kind: 'channel', channelId: 'c' }),
  sendTo({ kind: 'webhook', channelId: 'c', username: 'n', avatarUrl: 'u' }),
  sendTo({ kind: 'edit', messageLink: 'l' }, { content: 'hi', json: [] }),
  { ...base, op: 'placeholders' },
  { ...base, op: 'bindings' },
 ];
 for (const raw of accepted) assert.equal(parseRequest(raw).op, raw.op);

 refused({ ...base, op: 'design.get', setting: 's' });
 refused({ ...base, op: 'design.set', rowId: '1', json: {} });
 refused({ ...base, op: 'design.usedBy', setting: 's' });
 refused({ ...sendTo({ kind: 'channel', channelId: 'c' }), setting: undefined });
});

test('parseRequest refuses design.set whose json is not an object, an array or null', () => {
 for (const json of ['x', 1, true, undefined]) {
  refused({ ...base, op: 'design.set', setting: 's', rowId: '1', json });
 }
});

test('parseRequest refuses a malformed design.send', () => {
 refused(sendTo({ kind: 'dm', channelId: 'c' }));
 refused(sendTo(null));
 refused(sendTo('c'));
 refused(sendTo({ kind: 'channel' }));
 refused(sendTo({ kind: 'webhook', channelId: 1 }));
 refused(sendTo({ kind: 'edit', channelId: 'c' }));
 refused(sendTo({ kind: 'channel', channelId: 'c' }, { content: 5 }));
 refused(sendTo({ kind: 'channel', channelId: 'c' }, { json: null }));
 refused(sendTo({ kind: 'channel', channelId: 'c' }, { json: 'x' }));
 refused(sendTo({ kind: 'webhook', channelId: 'c', username: {} }));
});

test('parseRequest refuses a setting that is not an own key', () => {
 assert.throws(() =>
  parseRequest({ id: 'a', op: 'describe', guildId: G, userId: USER, setting: '' }),
 );
});

test('a channel of another guild is refused', async () => {
 const settings = plugin({ channels: { c1: { guild_id: '999', type: ChannelType.GuildText } } });
 assert.equal(await status(run(settings, field({ editor: EditorType.Channel }), 'c1')), 422);
});

test('an unknown channel is refused', async () => {
 assert.equal(await status(run(plugin(), field({ editor: EditorType.Channel }), 'nope')), 422);
});

test('a channel of this guild passes, a thread through the thread cache', async () => {
 const settings = plugin({
  channels: { c1: { guild_id: G, type: ChannelType.GuildText } },
  threads: { t1: { guild_id: G, type: ChannelType.PublicThread } },
 });
 const multi = field({ editor: EditorType.Channels, arity: FieldArity.Multi });
 assert.deepEqual(await run(settings, multi, ['c1', 't1']), ['c1', 't1']);
});

test('channelTypes are enforced and Category implies GuildCategory', async () => {
 const settings = plugin({ channels: { c1: { guild_id: G, type: ChannelType.GuildText } } });
 const voiceOnly = field({ editor: EditorType.Channel, channelTypes: [ChannelType.GuildVoice] });
 assert.equal(await status(run(settings, voiceOnly, 'c1')), 422);
 assert.equal(await status(run(settings, field({ editor: EditorType.Category }), 'c1')), 422);
});

test('a role above the acting user is refused', async () => {
 assert.equal(await status(run(plugin(), field({ editor: EditorType.Role }), 'high')), 403);
 assert.equal(await status(run(plugin(), field({ editor: EditorType.Role }), 'mid')), 403);
});

test('a role below the acting user passes', async () => {
 assert.equal(await run(plugin(), field({ editor: EditorType.Role }), 'low'), 'low');
});

test('the owner may set any role', async () => {
 const roles = field({ editor: EditorType.Roles, arity: FieldArity.Multi });
 assert.deepEqual(
  await run(plugin({ member: { roles: [] } }), roles, ['high'], { userId: OWNER }),
  ['high'],
 );
});

test('a role of another guild is refused', async () => {
 assert.equal(await status(run(plugin(), field({ editor: EditorType.Role }), 'foreign')), 422);
});

test('an uncached member is fetched through the API', async () => {
 const settings = plugin({ member: null, apiMember: { roles: ['high'] } });
 assert.equal(await run(settings, field({ editor: EditorType.Role }), 'mid'), 'mid');
});

test('an unresolvable member is refused with a clear reason', async () => {
 const settings = plugin({ member: null, apiMember: null });
 await assert.rejects(
  run(settings, field({ editor: EditorType.Role }), 'low'),
  (e: unknown) => e instanceof BridgeError && e.status === 422 && /member/i.test(e.message),
 );
});

test('an owner is recognised from the API when the guild is not cached', async () => {
 const settings = plugin({ guild: null, member: { roles: [] } });
 (settings as unknown as { getAPI: () => Promise<unknown> }).getAPI = async () => ({
  guilds: { get: async () => ({ owner_id: OWNER }), getMember: async () => failed },
 });
 assert.equal(
  await run(settings, field({ editor: EditorType.Role }), 'high', { userId: OWNER }),
  'high',
 );
});

test('arity: a list for single, a scalar for multi and more than 25 items are refused', async () => {
 const multi = field({ editor: EditorType.Strings, arity: FieldArity.Multi });
 assert.equal(await status(run(plugin(), field(), ['a'])), 422);
 assert.equal(await status(run(plugin(), multi, 'a')), 422);
 assert.equal(
  await status(
   run(
    plugin(),
    multi,
    Array.from({ length: 26 }, () => 'a'),
   ),
  ),
  422,
 );
});

test('plain objects, nested values and long strings are refused', async () => {
 assert.equal(
  await status(run(plugin(), field({ editor: EditorType.Number }), { increment: 1 })),
  422,
 );
 const multi = field({ editor: EditorType.Strings, arity: FieldArity.Multi });
 assert.equal(await status(run(plugin(), multi, [{ push: 'x' }])), 422);
 assert.equal(await status(run(plugin(), field(), 'x'.repeat(4001))), 422);
});

test('Boolean and Number editors need their primitive type', async () => {
 assert.equal(await status(run(plugin(), field({ editor: EditorType.Boolean }), 'true')), 422);
 assert.equal(await status(run(plugin(), field({ editor: EditorType.Number }), '5')), 422);
 assert.equal(await status(run(plugin(), field({ editor: EditorType.Duration }), Infinity)), 422);
 assert.equal(await run(plugin(), field({ editor: EditorType.Boolean }), false), false);
 assert.equal(await run(plugin(), field({ editor: EditorType.Number }), 5), 5);
});

test('a bigint column takes a numeric string and refuses garbage', async () => {
 const stored = { value: 1n };
 assert.equal(await run(plugin(), field({ editor: EditorType.Number }), '42', { stored }), 42n);
 assert.equal(
  await status(run(plugin(), field({ editor: EditorType.Number }), 'abc', { stored })),
  422,
 );
});

test('options: the value must be one of them and the option value is stored', async () => {
 const f = field({
  editor: EditorType.RoleMode,
  options: [
   { label: 'Stack', value: 'stack' },
   { label: 'Replace', value: 'replace' },
  ],
 });
 assert.equal(await run(plugin(), f, 'replace'), 'replace');
 assert.equal(await status(run(plugin(), f, 'other')), 422);
});

test('dynamic options are resolved before the membership check', async () => {
 const f = field({
  editor: EditorType.RoleMode,
  options: async () => [{ label: 'Mine', value: 'embed:1' }],
 });
 assert.equal(await run(plugin(), f, 'embed:1'), 'embed:1');
 assert.equal(await status(run(plugin(), f, 'embed:2')), 422);
});

test('dynamic options that fail to resolve refuse the value', async () => {
 const f = field({
  editor: EditorType.RoleMode,
  options: () => new Promise(() => undefined),
 });
 assert.equal(await status(run(plugin(), f, 'embed:1')), 422);
 const empty = field({ editor: EditorType.RoleMode, options: async () => [] });
 assert.equal(await status(run(plugin(), empty, 'embed:1')), 422);
 assert.equal(await run(plugin(), empty, ''), null);
});

test('null and an empty string clear the field without further checks', async () => {
 assert.equal(await run(plugin(), field({ editor: EditorType.Channel }), null), null);
 assert.equal(await run(plugin(), field({ editor: EditorType.Channel }), ''), null);
});

test('roles already stored are kept and may be removed without a check', async () => {
 const roles = field({ editor: EditorType.Roles, arity: FieldArity.Multi });
 const stored = { value: ['high', 'low'] };
 assert.deepEqual(await run(plugin(), roles, ['high', 'low'], { stored }), ['high', 'low']);
 assert.deepEqual(await run(plugin(), roles, ['low'], { stored }), ['low']);
 assert.deepEqual(
  await run(plugin({ member: { roles: ['plain'] } }), roles, ['high'], { stored }),
  ['high'],
 );
});

test('adding a role needs Manage Roles', async () => {
 await assert.rejects(
  run(plugin({ member: { roles: ['plain'] } }), field({ editor: EditorType.Role }), 'low'),
  (e: unknown) => e instanceof BridgeError && e.status === 403 && /Manage Roles/.test(e.message),
 );
});

test('@everyone and managed roles cannot be added, not even by the owner', async () => {
 const role = field({ editor: EditorType.Role });
 assert.equal(await status(run(plugin(), role, G, { userId: OWNER })), 422);
 assert.equal(await status(run(plugin(), role, 'bot', { userId: OWNER })), 422);
});

test('user fields take snowflakes only', async () => {
 assert.equal(await status(run(plugin(), field({ editor: EditorType.User }), 'abc')), 422);
 assert.equal(await run(plugin(), field({ editor: EditorType.User }), SNOWFLAKE), SNOWFLAKE);
 const users = field({ editor: EditorType.Users, arity: FieldArity.Multi });
 assert.equal(await status(run(plugin(), users, [SNOWFLAKE, 'x'])), 422);
});

test('voice fields get the channel check', async () => {
 const settings = plugin({ channels: { v1: { guild_id: '999', type: ChannelType.GuildVoice } } });
 assert.equal(await status(run(settings, field({ editor: EditorType.Voice }), 'v1')), 422);
});

test('editors without a dashboard check are refused', async () => {
 for (const editor of [
  EditorType.Mention,
  EditorType.Mentions,
  EditorType.Id,
  EditorType.GuildId,
 ]) {
  assert.equal(await status(run(plugin(), field({ editor }), SNOWFLAKE)), 422);
 }
});

test('durations are whole numbers of zero or more', async () => {
 const duration = field({ editor: EditorType.Duration });
 assert.equal(await status(run(plugin(), duration, -1)), 422);
 assert.equal(await status(run(plugin(), duration, 1.5)), 422);
 assert.equal(await run(plugin(), duration, 30), 30);
});

test('a Strings field is a list even without arity Multi', async () => {
 const strings = field({ editor: EditorType.Strings });
 assert.deepEqual(await run(plugin(), strings, ['a', 'b']), ['a', 'b']);
 assert.equal(await status(run(plugin(), strings, 'a')), 422);
});

const savedDesign = { table: 'welcomeSetting', embed: 'embed', components: 'components' } as const;

test('a saved design outside the listed options passes on to the field write', async () => {
 const f = field({
  editor: EditorType.SavedDesign,
  savedDesign,
  options: async () => {
   throw new Error('not listed');
  },
 });
 assert.equal(await run(plugin(), f, 'c:999'), 'c:999');
 assert.equal(await run(plugin(), f, 'e:1'), 'e:1');
 assert.equal(await run(plugin(), f, noSavedDesign), noSavedDesign);
});

test('a saved design value must be None or a kind with a numeric id', async () => {
 const f = field({
  editor: EditorType.SavedDesign,
  savedDesign,
  options: async () => [{ label: 'Garbage', value: 'garbage' }],
 });
 for (const value of ['garbage', 'c:', 'embed:1', 'x:1', 'c:1a', 7]) {
  await assert.rejects(
   run(plugin(), f, value),
   (e: BridgeError) => e.status === 422 && e.message === 'Not a saved design',
  );
 }
});

test('the saved design editor without a saved design ref is checked against its options', async () => {
 const f = field({
  editor: EditorType.SavedDesign,
  options: async () => [{ label: 'One', value: 'c:1' }],
 });
 assert.equal(await run(plugin(), f, 'c:1'), 'c:1');
 await assert.rejects(
  run(plugin(), f, 'c:999'),
  (e: BridgeError) => e.status === 422 && e.message === 'Not one of the options',
 );
});

test('an option field that is not a saved design still refuses an unknown value', async () => {
 const f = field({
  editor: EditorType.RoleMode,
  options: async () => [{ label: 'Stack', value: 'stack' }],
 });
 await assert.rejects(
  run(plugin(), f, 'c:1'),
  (e: BridgeError) => e.status === 422 && e.message === 'Not one of the options',
 );
});

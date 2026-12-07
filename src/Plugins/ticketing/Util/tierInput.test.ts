import assert from 'node:assert/strict';
import { test } from 'node:test';

import { TicketType, type TicketSetting } from '@ayako/database';
import { ChannelType } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import createTranslator from '../../../Util/translator.js';
import { TierErrors } from '../Classes/Enums.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import type TicketPlugin from '../Plugin.js';

import { checkTierFields, checkTierInput, translateTierError } from './tierInput.js';

const G = '1';
const OTHER_G = '2';

const channels: Record<string, { guild_id: string; type: ChannelType }> = {
 text: { guild_id: G, type: ChannelType.GuildText },
 forum: { guild_id: G, type: ChannelType.GuildForum },
 category: { guild_id: G, type: ChannelType.GuildCategory },
 foreign: { guild_id: OTHER_G, type: ChannelType.GuildText },
};

const errors: string[] = [];
const plugin = {
 client: {
  cache: {
   roles: {
    getAll: async (id: string) => (id === G ? [{ id: G }, { id: 'r1' }, { id: 'r2' }] : []),
   },
   channels: { get: async (id: string) => channels[id] ?? null },
  },
 },
 nonFatalError: (_error: unknown, context: string) => {
  errors.push(context);
 },
} as unknown as TicketPlugin;

const system = (type: TicketType) => ({ type }) as TicketSetting;

const raw = (over: Partial<Parameters<typeof checkTierInput>[2]> = {}) => ({
 name: 'Tier 1',
 claimRoles: ['r1'],
 category: null,
 channel: null,
 reminderSeconds: 0,
 ...over,
});

const check = (type: TicketType, over: Partial<Parameters<typeof checkTierInput>[2]> = {}) =>
 checkTierInput.call(plugin, G, system(type), raw(over));

test('trims the name and returns the input', async () => {
 assert.deepEqual(
  await check(TicketType.Channel, {
   name: '  Senior  ',
   category: 'category',
   reminderSeconds: 60,
  }),
  { name: 'Senior', claimRoles: ['r1'], category: 'category', channel: null, reminderSeconds: 60 },
 );
 assert.deepEqual(await check(TicketType.Thread, { channel: 'forum' }), {
  name: 'Tier 1',
  claimRoles: ['r1'],
  category: null,
  channel: 'forum',
  reminderSeconds: 0,
 });
});

test('checks the name first, then its length', async () => {
 assert.equal(await check(TicketType.Channel, { name: '   ' }), TierErrors.nameRequired);
 assert.equal(
  await check(TicketType.Channel, { name: ' ', reminderSeconds: Number.NaN }),
  TierErrors.nameRequired,
 );
 assert.equal(await check(TicketType.Channel, { name: 'x'.repeat(81) }), TierErrors.nameTooLong);
 assert.notEqual(await check(TicketType.Channel, { name: 'x'.repeat(80) }), TierErrors.nameTooLong);
});

test('the reminder must be a whole number of seconds of at least 0', async () => {
 for (const reminderSeconds of [Number.NaN, -1, 1.5, Number.MAX_SAFE_INTEGER + 2]) {
  assert.equal(await check(TicketType.Channel, { reminderSeconds }), TierErrors.invalidReminder);
 }
});

test('claim roles must be at most 25 roles of the server other than everyone', async () => {
 const many = Array.from({ length: 26 }, () => 'r1');
 assert.equal(await check(TicketType.Channel, { claimRoles: many }), TierErrors.invalidRoles);
 assert.equal(await check(TicketType.Channel, { claimRoles: [G] }), TierErrors.invalidRoles);
 assert.equal(await check(TicketType.Channel, { claimRoles: ['r9'] }), TierErrors.invalidRoles);
 assert.notEqual(await check(TicketType.Channel, { claimRoles: [] }), TierErrors.invalidRoles);
});

test('thread systems take only a text or forum channel of the server', async () => {
 for (const type of [TicketType.Thread, TicketType.dmToThread]) {
  assert.equal(await check(type, { category: 'category' }), TierErrors.invalidPlacement);
  assert.equal(await check(type, { channel: 'category' }), TierErrors.invalidPlacement);
  assert.equal(await check(type, { channel: 'foreign' }), TierErrors.invalidPlacement);
  assert.equal(await check(type, { channel: 'gone' }), TierErrors.invalidPlacement);
  assert.notEqual(await check(type, { channel: 'text' }), TierErrors.invalidPlacement);
 }
});

test('other systems take only a category of the server', async () => {
 for (const type of [TicketType.Channel, TicketType.dmToChannel]) {
  assert.equal(await check(type, { channel: 'text' }), TierErrors.invalidPlacement);
  assert.equal(await check(type, { category: 'text' }), TierErrors.invalidPlacement);
  assert.notEqual(await check(type, { category: 'category' }), TierErrors.invalidPlacement);
 }
});

test('the field check needs no cache and skips roles and placement', () => {
 assert.deepEqual(checkTierFields(raw({ name: ' A ', claimRoles: ['r9'], channel: 'gone' })), {
  name: 'A',
  claimRoles: ['r9'],
  category: null,
  channel: 'gone',
  reminderSeconds: 0,
 });
 assert.equal(
  checkTierFields(raw({ name: ' ', reminderSeconds: Number.NaN })),
  TierErrors.nameRequired,
 );
 assert.equal(checkTierFields(raw({ reminderSeconds: Number.NaN })), TierErrors.invalidReminder);
});

test('translates the editor errors and logs anything else', () => {
 const t = { ...createTranslator(en), base: createTranslator(base) } as unknown as Awaited<
  ReturnType<TicketPlugin['t']>
 >;
 const say = (code: string) => translateTierError.call(plugin, t, new Error(code));

 assert.equal(say(TierErrors.nameRequired), 'A tier name is required.');
 assert.equal(say(TierErrors.nameTooLong), 'A tier name can be at most 80 characters.');
 assert.equal(say(TierErrors.notFound), en.tierEditor.errors.notFound);
 assert.equal(say(TierErrors.forumTagBudget), en.tierEditor.errors.forumTagBudget);
 assert.equal(say(TierErrors.invalidPlacement), en.tierEditor.errors.invalidPlacement);
 assert.equal(say(TierErrors.invalidRoles), en.tierEditor.errors.invalidRoles);
 assert.equal(
  say(TierErrors.invalidReminder),
  'The reminder must be a whole number of seconds, 0 or more.',
 );
 assert.deepEqual(errors, []);

 assert.equal(say('boom'), 'The tier could not be saved. Please try again.');
 assert.deepEqual(errors, ['tierSave']);
});

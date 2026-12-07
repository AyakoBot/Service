import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
 ApplicationCommandOptionType,
 ApplicationCommandType,
 type APIApplicationCommand,
} from 'discord-api-types/v10';

import { interactions } from '../../rp/Constants/interactions.js';
import { HelpTopic, rpActionsName } from '../Classes/Topics.js';

import { buildCatalog, EntryKind, groupsOf } from './catalog.js';
import { fleetData, guildBotData, mainBotData, mainBotTopics } from './helpFixture.js';
import { normalizeCommands } from './normalize.js';

const command = (name: string, options: APIApplicationCommand['options'] = []) =>
 ({
  id: `id-${name}`,
  application_id: 'app',
  name,
  description: name,
  type: ApplicationCommandType.ChatInput,
  options,
 }) as APIApplicationCommand;

const sub = (name: string) => ({
 name,
 description: name,
 type: ApplicationCommandOptionType.Subcommand as const,
});

test('the main bot catalog collapses RP actions and skips help and settings', () => {
 const catalog = buildCatalog(mainBotData());
 const actions = catalog.entries.filter((entry) => entry.kind === EntryKind.RpActions);
 const names = catalog.entries.map((entry) => entry.name);

 assert.equal(actions.length, 1);
 assert.equal(actions[0]!.name, rpActionsName);
 assert.deepEqual(
  actions[0]!.views.map((view) => view.name),
  ['actions-0', 'actions-1', 'actions-2'],
 );
 assert.ok(!names.includes('help'));
 assert.ok(!names.includes('settings'));
 assert.equal(catalog.flat, false);
 assert.equal(catalog.slashCount, 38);
 assert.equal(catalog.contextCount, 6);
 assert.equal(catalog.entries.length, 44);

 Object.entries(mainBotTopics).forEach(([topic, expected]) => {
  const listed = catalog.topics.find((group) => group.topic === topic)?.entries ?? [];
  assert.deepEqual(listed.map((entry) => entry.name).sort(), [...expected].sort(), topic);
 });
});

test('topics come in enum order, without empty topics, context menus last', () => {
 const catalog = buildCatalog(mainBotData());
 const order = Object.values(HelpTopic);
 const topics = catalog.topics.map((group) => group.topic);

 assert.deepEqual(
  topics,
  order.filter((topic) => topics.includes(topic)),
 );
 assert.ok(!topics.includes(HelpTopic.Other));
 assert.ok(catalog.topics.every((group) => group.entries.length > 0));

 const utility = catalog.topics.find((group) => group.topic === HelpTopic.Utility)!.entries;
 const kinds = utility.map((entry) => entry.kind);
 assert.equal(kinds.indexOf(EntryKind.ContextMenu), kinds.length - 3);
 assert.deepEqual(
  utility.slice(0, -3).map((entry) => entry.name),
  ['afk', 'component-builder', 'embed-builder', 'emojis', 'reminder', 'stickers', 'stp'],
 );
 assert.deepEqual(
  catalog.entries,
  catalog.topics.flatMap((group) => group.entries),
 );
});

test('a small bot is flat', () => {
 const catalog = buildCatalog(fleetData(['ticket', 'tag', 'ping']));

 assert.equal(catalog.flat, true);
 assert.equal(catalog.slashCount, 3);
 assert.equal(catalog.contextCount, 0);
});

test('every actions command collapses into one entry whatever its index', () => {
 const catalog = buildCatalog(
  fleetData(['actions-3', 'actions-1', 'actions-4', 'actions-2', 'rp']),
 );
 const actions = catalog.entries.filter((entry) => entry.kind === EntryKind.RpActions);

 assert.equal(actions.length, 1);
 assert.equal(actions[0]!.topic, HelpTopic.Fun);
 assert.deepEqual(
  actions[0]!.views.map((view) => view.name),
  ['actions-1', 'actions-2', 'actions-3', 'actions-4'],
 );
 assert.equal(catalog.slashCount, 2);
});

test('groupsOf keeps the /mod groups in registry order', () => {
 const data = mainBotData();
 const mod = data.surface.byPath.get('mod')!;
 const groups = groupsOf(data.surface, mod);
 const direct = groups[0]!.name === null ? 1 : 0;

 assert.equal(groups.length, 9 + direct);
 assert.equal(
  groups.reduce((total, group) => total + group.leaves.length, 0),
  52,
 );
 assert.ok(groups.every((group) => group.leaves.length <= 25));
 assert.deepEqual(
  groups.slice(direct).map((group) => group.name),
  ['ban', 'mute', 'channel', 'clear', 'strike', 'warn', 'role', 'record', 'nick'],
 );
});

test('groupsOf splits direct subcommands from groups', () => {
 const surface = normalizeCommands([
  command('mod', [
   sub('kick'),
   {
    name: 'clear',
    description: 'clear',
    type: ApplicationCommandOptionType.SubcommandGroup,
    options: [sub('user'), sub('all')],
   },
   sub('ban'),
   {
    name: 'automod',
    description: 'automod',
    type: ApplicationCommandOptionType.SubcommandGroup,
    options: [sub('rules')],
   },
  ]),
  command('ping'),
 ]);

 const groups = groupsOf(surface, surface.byPath.get('mod')!);

 assert.deepEqual(
  groups.map((group) => [group.name, group.leaves.map((leaf) => leaf.fullName)]),
  [
   [null, ['mod kick', 'mod ban']],
   ['clear', ['mod clear user', 'mod clear all']],
   ['automod', ['mod automod rules']],
  ],
 );
 assert.deepEqual(groupsOf(surface, surface.byPath.get('ping')!), []);
});

test('top-level RP verbs from the old bot join the single RP actions entry', async () => {
 const catalog = buildCatalog(await guildBotData());
 const actions = catalog.entries.filter((entry) => entry.kind === EntryKind.RpActions);
 const names = actions[0]!.views.map((view) => view.name);

 assert.equal(actions.length, 1);
 assert.equal(actions[0]!.topic, HelpTopic.Fun);
 interactions.forEach((verb) => assert.ok(names.includes(verb.name), verb.name));
 ['actions-0', 'actions-1', 'actions-2'].forEach((name) => assert.ok(names.includes(name)));
 assert.ok(!catalog.topics.some((group) => group.topic === HelpTopic.Other));
 assert.ok(
  catalog.entries.every(
   (entry) =>
    entry.kind === EntryKind.RpActions || !interactions.some((verb) => verb.name === entry.name),
  ),
 );
 assert.ok(
  catalog.topics
   .find((group) => group.topic === HelpTopic.Roles)!
   .entries.some((entry) => entry.name === 'boosts'),
 );
});

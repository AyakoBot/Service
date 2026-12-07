import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SettingsCategory } from '../../../Classes/abstracts/Plugin.js';
import type Client from '../../../Classes/Client.js';
import buildCommandBody, { settingsCommandName } from '../../../Util/buildCommandBody.js';
import AFKPlugin from '../../afk/Plugin.js';
import BoostersPlugin from '../../boosters/Plugin.js';
import BumpRemindersPlugin from '../../bumpReminders/Plugin.js';
import ComponentBuilderPlugin from '../../componentBuilder/Plugin.js';
import ConfessionsPlugin from '../../confessions/Plugin.js';
import CustomClientsPlugin from '../../customClients/Plugin.js';
import CustomRolesPlugin from '../../customRoles/Plugin.js';
import EconomyPlugin from '../../economy/Plugin.js';
import EmbedBuilderPlugin from '../../embedBuilder/Plugin.js';
import EvalPlugin from '../../eval/Plugin.js';
import FilterScraperPlugin from '../../filterScraper/Plugin.js';
import InfoPlugin from '../../info/Plugin.js';
import RemindersPlugin from '../../reminders/Plugin.js';
import RPPlugin from '../../rp/Plugin.js';
import SettingsPlugin from '../../settings/Plugin.js';
import SuggestionsPlugin from '../../suggestions/Plugin.js';
import VerificationPlugin from '../../verification/Plugin.js';
import WelcomePlugin from '../../welcome/Plugin.js';
import HelpPlugin from '../Plugin.js';
import { mainBotTopics } from '../Util/helpFixture.js';

import { HelpCommand } from './Commands.js';
import { HelpTopic, rpActionsName, topicOfCommand, topicOfSettings } from './Topics.js';

const stubClient = (): Client =>
 ({
  plugins: [],
  cache: { on: () => undefined, scheduleDb: undefined },
  getBaseAPI: () => ({ botId: '650691698409734151' }),
 }) as unknown as Client;

const pluginClasses = [
 AFKPlugin,
 FilterScraperPlugin,
 SettingsPlugin,
 CustomClientsPlugin,
 EvalPlugin,
 EmbedBuilderPlugin,
 ComponentBuilderPlugin,
 InfoPlugin,
 WelcomePlugin,
 RemindersPlugin,
 CustomRolesPlugin,
 EconomyPlugin,
 ConfessionsPlugin,
 BumpRemindersPlugin,
 VerificationPlugin,
 RPPlugin,
 BoostersPlugin,
 SuggestionsPlugin,
 HelpPlugin,
] as unknown as (new (client: Client) => Client['plugins'][number])[];

const uncovered = new Set<string>([HelpCommand.Help, settingsCommandName]);

test('every topic-table entry maps the spec assignment', () => {
 Object.entries(mainBotTopics).forEach(([topic, names]) => {
  names
   .filter((name) => name !== rpActionsName)
   .forEach((name) => assert.equal(topicOfCommand(name), topic, name));
 });

 assert.equal(topicOfCommand('mod'), HelpTopic.Moderation);
 assert.equal(topicOfCommand('View Raw'), HelpTopic.Info);
 assert.equal(topicOfCommand('custom-role'), HelpTopic.Roles);
 assert.equal(topicOfCommand('rank'), HelpTopic.Leveling);
 assert.equal(topicOfCommand('baltop'), HelpTopic.Economy);
 assert.equal(topicOfCommand('images'), HelpTopic.Fun);
 assert.equal(topicOfCommand('Open Ticket'), HelpTopic.Channels);
 assert.equal(topicOfCommand('Stick Message'), HelpTopic.Utility);
 assert.equal(topicOfCommand('vote'), HelpTopic.Vote);
 assert.equal(topicOfCommand(HelpCommand.Plugins), HelpTopic.Info);
 assert.equal(topicOfCommand('not-a-command'), HelpTopic.Other);
 assert.equal(topicOfCommand('nope'), HelpTopic.Fun);
 assert.equal(topicOfCommand('constructor'), HelpTopic.Other);
});

test('every RP actions command maps to Fun whatever its index', () => {
 ['actions-0', 'actions-1', 'actions-2', 'actions-3', 'actions-4'].forEach((name) =>
  assert.equal(topicOfCommand(name), HelpTopic.Fun, name),
 );
});

test('every locally registered command has a topic', () => {
 const client = stubClient();
 client.plugins.push(...pluginClasses.map((PluginClass) => new PluginClass(client)));

 const names = buildCommandBody.call(client).map((body) => body.name);
 const missing = names.filter(
  (name) => !uncovered.has(name) && topicOfCommand(name) === HelpTopic.Other,
 );

 assert.ok(names.length > 20);
 assert.deepEqual(missing, []);
});

test('settings categories map per the spec', () => {
 assert.equal(topicOfSettings(SettingsCategory.Automation), HelpTopic.Moderation);
 assert.equal(topicOfSettings(SettingsCategory.Logging), HelpTopic.Moderation);
 assert.equal(topicOfSettings(SettingsCategory.Moderation), HelpTopic.Moderation);
 assert.equal(topicOfSettings(SettingsCategory.Nitro), HelpTopic.Roles);
 assert.equal(topicOfSettings(SettingsCategory.Shop), HelpTopic.Economy);
 assert.equal(topicOfSettings('logs'), HelpTopic.Moderation);
 assert.equal(topicOfSettings('unknown'), null);
 assert.equal(topicOfSettings('constructor'), null);
 Object.values(SettingsCategory).forEach((category) =>
  assert.notEqual(topicOfSettings(category), null, category),
 );
});

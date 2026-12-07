import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
 ApplicationCommandOptionType,
 ComponentType,
 InteractionType,
 PermissionFlagsBits,
} from 'discord-api-types/v10';

import { SettingsCategory } from '../../../../Classes/abstracts/Plugin.js';
import { HelpView, blankSession, type SessionEntry } from '../../Classes/HelpSession.js';
import type { HelpPanelData } from '../../Classes/HelpTypes.js';
import { HelpField, HelpRoute, queryLimit } from '../../Classes/Routes.js';
import { HelpTopic, topicOfSettings } from '../../Classes/Topics.js';
import { groupsOf } from '../../Util/catalog.js';
import {
 baseAppId,
 fleetData,
 mainBotData,
 nodesOf,
 stubPlugin,
 type FixtureNode,
} from '../../Util/helpFixture.js';
import handler from './index.js';

const interaction = (type: InteractionType, data: object, permissions = '0') =>
 ({
  id: '1',
  application_id: baseAppId,
  token: 't',
  type,
  guild_id: '9',
  member: { permissions },
  data,
 }) as never;

const helpCommand = (query?: string) =>
 interaction(InteractionType.ApplicationCommand, {
  id: '2',
  name: 'help',
  type: 1,
  options: query
   ? [{ name: 'command', type: ApplicationCommandOptionType.String, value: query }]
   : [],
 });

const click = (customId: string, values?: string[], permissions?: string) =>
 interaction(
  InteractionType.MessageComponent,
  values
   ? { custom_id: customId, component_type: ComponentType.StringSelect, values }
   : { custom_id: customId, component_type: ComponentType.Button },
  permissions,
 );

const setup = (data: HelpPanelData, session: Partial<SessionEntry> = {}) => {
 const stub = stubPlugin(data);
 const sessionId = stub.plugin.sessions.create({ ...blankSession, ...session });
 const route = (route: HelpRoute, ...args: number[]) =>
  stub.plugin.getRoute(route, sessionId, ...args);
 const press = (customId: string, values?: string[], permissions?: string) =>
  handler.call(stub.plugin, click(customId, values, permissions));
 const state = () => stub.plugin.sessions.get(sessionId)!;
 const names = () => stub.calls.map((call) => call.name);
 const edited = (): FixtureNode[] => {
  const body = stub.calls.filter((call) => call.name === 'edit').at(-1)!.args[3] as {
   components: FixtureNode[];
  };

  return nodesOf({ toJSON: () => body.components[0] });
 };
 const text = () =>
  edited()
   .map((node) => node.content ?? '')
   .join('\n');

 return { ...stub, sessionId, route, press, state, names, edited, text };
};

const tenCommands = () => fleetData(Array.from({ length: 10 }, (_, index) => `c${index}`));

test('help on the main bot is answered', async () => {
 const { plugin, names, errors } = setup(mainBotData());

 await handler.call(plugin, helpCommand());

 assert.equal(names()[0], 'defer');
 assert.equal(names().at(-1), 'edit');
 assert.deepEqual(errors, []);
});

test('a click on the panel is deferred as an update before it is rebuilt', async () => {
 const { press, route, names, errors } = setup(mainBotData());

 await press(route(HelpRoute.Home));

 assert.equal(names()[0], 'deferUpdate');
 assert.equal(names().at(-1), 'edit');
 assert.deepEqual(errors, []);
});

test('an expired session answers with the notice and renders nothing', async () => {
 const { plugin, names } = setup(mainBotData());

 await handler.call(plugin, click(plugin.getRoute(HelpRoute.Home, 'gone')));

 assert.deepEqual(names(), ['reply']);
});

test('/help command:hug opens the RP page', async () => {
 const { plugin, text, errors } = setup(mainBotData());

 await handler.call(plugin, helpCommand('hug'));

 assert.ok(text().includes('## RP actions'));
 assert.deepEqual(errors, []);
});

test('an unknown query opens home with a notice', async () => {
 const { plugin, text, errors } = setup(mainBotData());

 await handler.call(plugin, helpCommand('bann'));

 const notice = text()
  .split('\n')
  .find((line) => line.startsWith('-# Nothing called `bann`. Closest: '));

 assert.ok(text().includes('## Ayako Help'));
 assert.ok(notice);
 assert.equal(notice.match(/`[^`]+`/g)?.length, 4);
 assert.ok(notice.includes('`balance`'));
 assert.deepEqual(errors, []);
});

test('a 4000-character query is echoed capped and the panel stays in budget', async () => {
 const { plugin, text, errors } = setup(mainBotData());

 await handler.call(plugin, helpCommand('q'.repeat(4000)));

 assert.ok(text().includes(`\`${'q'.repeat(queryLimit)}\``));
 assert.ok(!text().includes('q'.repeat(queryLimit + 1)));
 assert.ok(text().length <= 4000, `${text().length} characters`);
 assert.deepEqual(errors, []);
});

test('the command option and the search input cap the query', () => {
 const { plugin } = setup(mainBotData());
 const body = plugin.getCommands().commands[0]!.toJSON() as {
  options: { name: string; max_length?: number }[];
 };

 assert.equal(body.options.find((option) => option.name === 'command')?.max_length, queryLimit);
});

test('an unknown help route answers expired, v2 and foreign routes stay silent', async () => {
 const { plugin, names } = setup(mainBotData());

 await handler.call(plugin, click('help/pick_1', ['mod']));
 await handler.call(plugin, click('help/scope_1', ['settings']));

 assert.deepEqual(names(), ['reply', 'reply']);

 await handler.call(plugin, click('help/select_1', ['mod']));
 await handler.call(plugin, click('help/list_1'));
 await handler.call(plugin, click('ticket/open_1'));

 assert.deepEqual(names(), ['reply', 'reply']);
});

const detailsTitle =
 'Details on a topic page opens the command and Back returns to the same topic page';

test(detailsTitle, async () => {
 const { press, route, state, text, errors } = setup(tenCommands(), {
  view: HelpView.Topic,
  topic: HelpTopic.Other,
  topicPage: 2,
 });

 await press(route(HelpRoute.Open, 9));

 assert.equal(state().view, HelpView.Leaf);
 assert.equal(state().path, 'c9');
 assert.ok(text().includes('`/c9 [user]`'));

 await press(route(HelpRoute.Back));

 assert.equal(state().view, HelpView.Topic);
 assert.equal(state().topicPage, 2);
 assert.ok(text().includes('-# Help › Other'));
 assert.deepEqual(errors, []);
});

test('a stale Details index falls back to the topic page', async () => {
 const { press, route, state, text } = setup(tenCommands(), {
  view: HelpView.Topic,
  topic: HelpTopic.Other,
  topicPage: 2,
 });

 await press(route(HelpRoute.Open, 99));

 assert.equal(state().view, HelpView.Topic);
 assert.equal(state().topicPage, 2);
 assert.ok(text().includes('-# Help › Other'));
});

test('a command named self_roles routes through Details', async () => {
 const { press, route, state, errors } = setup(fleetData(['self_roles']));

 await press(route(HelpRoute.Open, 0));

 assert.equal(state().view, HelpView.Leaf);
 assert.equal(state().path, 'self_roles');

 await press(route(HelpRoute.Back));

 assert.equal(state().view, HelpView.Home);
 assert.deepEqual(errors, []);
});

test('Back from a subcommand page returns to its group page', async () => {
 const data = mainBotData();
 const { press, route, state, errors } = setup(data, {
  view: HelpView.Command,
  topic: HelpTopic.Moderation,
  path: 'mod',
 });
 const groups = groupsOf(data.surface, data.surface.byPath.get('mod')!);
 const ban = groups.findIndex((group) => group.name === 'ban');
 const temp = groups[ban]!.leaves.findIndex((leaf) => leaf.name === 'temp');

 await press(route(HelpRoute.Group), [String(ban)]);

 assert.equal(state().view, HelpView.Group);
 assert.equal(state().group, 'mod ban');

 await press(route(HelpRoute.Leaf), [String(temp)]);

 assert.equal(state().view, HelpView.Leaf);
 assert.equal(state().path, 'mod ban temp');

 await press(route(HelpRoute.Back));

 assert.equal(state().view, HelpView.Group);
 assert.equal(state().group, 'mod ban');

 await press(route(HelpRoute.Back));

 assert.equal(state().view, HelpView.Command);

 await press(route(HelpRoute.Back));

 assert.equal(state().view, HelpView.Topic);
 assert.equal(state().topic, HelpTopic.Moderation);
 assert.deepEqual(errors, []);
});

test('Share without Manage Server answers with the notice and posts nothing', async () => {
 const { press, route, names } = setup(mainBotData(), { view: HelpView.Leaf, path: 'balance' });

 await press(route(HelpRoute.Share));

 assert.deepEqual(names(), ['reply']);
});

test('Share with Manage Server posts a copy without action rows', async () => {
 const { press, route, names, edited, calls, sessionId, plugin, errors } = setup(mainBotData(), {
  view: HelpView.Command,
  topic: HelpTopic.Moderation,
  path: 'mod',
  notice: 'viewer hint',
 });
 const before = plugin.sessions.get(sessionId);

 await press(route(HelpRoute.Share), undefined, String(PermissionFlagsBits.ManageGuild));

 const [, , deferBody] = calls[0]!.args as [string, string, { flags?: number }];
 const nodes = edited();

 assert.deepEqual(names(), ['defer', 'edit']);
 assert.equal(deferBody.flags, undefined);
 assert.ok(nodes.some((node) => node.content?.includes('## /mod')));
 assert.ok(nodes.every((node) => !node.content?.includes('viewer hint')));
 assert.ok(nodes.every((node) => node.type !== ComponentType.ActionRow && !node.accessory));
 assert.deepEqual(plugin.sessions.get(sessionId), before);
 assert.deepEqual(errors, []);
});

test('Search submit updates the panel to the found command', async () => {
 const { plugin, press, route, state, names, calls, text, sessionId, errors } =
  setup(mainBotData());

 await press(route(HelpRoute.Search));

 const [, , modal] = calls[0]!.args as [
  string,
  string,
  { custom_id: string; components: { components: { max_length: number }[] }[] },
 ];

 assert.deepEqual(names(), ['modal']);
 assert.equal(modal.custom_id, plugin.getRoute(HelpRoute.Find, sessionId));
 assert.equal(modal.components[0]!.components[0]!.max_length, queryLimit);

 await handler.call(
  plugin,
  interaction(InteractionType.ModalSubmit, {
   custom_id: modal.custom_id,
   components: [
    {
     type: ComponentType.ActionRow,
     components: [{ custom_id: HelpField.Query, value: 'balance' }],
    },
   ],
  }),
 );

 assert.deepEqual(names(), ['modal', 'deferUpdate', 'edit']);
 assert.equal(state().view, HelpView.Leaf);
 assert.equal(state().path, 'balance');
 assert.ok(text().includes('`/balance [user]`'));
 assert.deepEqual(errors, []);
});

const settingsTitle =
 'Settings on a topic page opens its first area and Commands returns to the topic';

test(settingsTitle, async () => {
 const { press, route, state, text, errors } = setup(mainBotData(), {
  view: HelpView.Topic,
  topic: HelpTopic.Moderation,
 });
 const first = Object.values(SettingsCategory).find(
  (category) => topicOfSettings(category) === HelpTopic.Moderation,
 );

 await press(route(HelpRoute.Settings));

 assert.equal(state().view, HelpView.Area);
 assert.equal(state().area, first);

 await press(route(HelpRoute.Area), [SettingsCategory.Logging]);

 assert.equal(state().area, SettingsCategory.Logging);

 await press(route(HelpRoute.Commands));

 assert.equal(state().view, HelpView.Topic);
 assert.equal(state().topic, HelpTopic.Moderation);
 assert.ok(text().includes('-# Help › Moderation'));

 await press(route(HelpRoute.Settings));
 await press(route(HelpRoute.Back));

 assert.equal(state().view, HelpView.Settings);
 assert.deepEqual(errors, []);
});

test('a fuzzy query opens the closest page with the notice above it', async () => {
 const { plugin, text, errors } = setup(mainBotData());

 await handler.call(plugin, helpCommand('balanc'));

 const notice = text().indexOf('-# No Command matches `balanc`. The closest I have is `balance`.');

 assert.ok(notice >= 0);
 assert.ok(notice < text().indexOf('-# Help › Economy'));
 assert.ok(text().includes('`/balance [user]`'));
 assert.deepEqual(errors, []);
});

test('the next click clears the notice', async () => {
 const { press, route, state, text } = setup(mainBotData(), {
  view: HelpView.Leaf,
  path: 'balance',
  notice: 'hint',
 });

 await press(route(HelpRoute.Home));

 assert.equal(state().notice, null);
 assert.ok(!text().includes('hint'));
});

test('/help command:Open Ticket opens the right-click entry on its topic page', async () => {
 const { plugin, text, errors } = setup(mainBotData());

 for (const query of ['Open Ticket', 'open ticket']) {
  await handler.call(plugin, helpCommand(query));

  assert.ok(text().includes('-# Help › Channels'), query);
  assert.ok(text().includes('**Right-click**'), query);
 }

 assert.deepEqual(errors, []);
});

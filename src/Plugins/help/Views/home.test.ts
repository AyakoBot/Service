import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ComponentType } from 'discord-api-types/v10';

import { blankSession } from '../Classes/HelpSession.js';
import { HelpRoute } from '../Classes/Routes.js';
import { topicIcon } from '../Classes/Topics.js';
import {
 fixtureContext,
 fleetData,
 mainBotData,
 nodesOf,
 settingsOnlyData,
 type FixtureNode,
} from '../Util/helpFixture.js';

import home from './home.js';
import settingsIndex from './settingsIndex.js';

const textOf = (nodes: FixtureNode[]): string =>
 nodes
  .filter((node) => node.type === ComponentType.TextDisplay)
  .map((node) => node.content)
  .join('\n');

const ofType = (nodes: FixtureNode[], type: ComponentType): FixtureNode[] =>
 nodes.filter((node) => node.type === type);

test('home lists one line per non-empty topic and no command lines', async () => {
 const ctx = await fixtureContext(mainBotData(), {
  ...blankSession,
  notice: 'Nothing called `x`.',
 });
 const nodes = nodesOf(home(ctx));
 const text = textOf(nodes);

 ctx.catalog.topics.forEach(({ topic }) =>
  assert.equal(text.split(`**${ctx.t.topics[topic]()}**`).length - 1, 1, topic),
 );
 assert.equal(text.split('</').length - 1, 1);
 assert.ok(text.includes(`</help:1>`));
 assert.ok(text.includes('-# Nothing called `x`.'));
 assert.ok(text.includes('Pick a topic. 38 commands, 6 right-click.'));
 assert.equal(ofType(nodes, ComponentType.Section).length, 0);
});

test('home select offers every non-empty topic', async () => {
 const ctx = await fixtureContext(mainBotData());
 const nodes = nodesOf(home(ctx));
 const [select] = ofType(nodes, ComponentType.StringSelect);
 const buttons = ofType(nodes, ComponentType.Button).map((node) => node.custom_id);

 assert.equal(select!.custom_id, ctx.plugin.getRoute(HelpRoute.Topic, 's1'));
 assert.deepEqual(
  select!.options!.map((option) => option.value),
  ctx.catalog.topics.map((group) => group.topic),
 );
 assert.ok(
  select!.options!.every(
   (option) => option.label.length <= 25 && (option.description ?? '').length <= 50,
  ),
 );
 assert.deepEqual(buttons, [
  ctx.plugin.getRoute(HelpRoute.Settings, 's1'),
  ctx.plugin.getRoute(HelpRoute.Search, 's1'),
 ]);
 assert.ok(nodes.length <= 40);
});

test('a flat bot home shows cards and no topic select', async () => {
 const ctx = await fixtureContext(fleetData(['ticket', 'tag', 'ping']));
 const nodes = nodesOf(home(ctx));
 const buttons = ofType(nodes, ComponentType.Button).map((node) => node.custom_id);

 assert.equal(ofType(nodes, ComponentType.StringSelect).length, 0);
 assert.equal(ofType(nodes, ComponentType.Section).length, 3);
 assert.ok(!textOf(nodes).includes(`-# ${ctx.t.panel.crumb()} ›`));
 assert.ok(buttons.includes(ctx.plugin.getRoute(HelpRoute.Search, 's1')));
 assert.ok(!buttons.includes(ctx.plugin.getRoute(HelpRoute.Settings, 's1')));
 assert.ok(!buttons.includes(ctx.plugin.getRoute(HelpRoute.Home, 's1')));
});

test('home without commands renders the empty notice and no select', async () => {
 const ctx = await fixtureContext(fleetData([]));
 const nodes = nodesOf(home(ctx));

 assert.ok(textOf(nodes).includes(ctx.t.panel.empty()));
 assert.equal(ofType(nodes, ComponentType.StringSelect).length, 0);
 assert.equal(ofType(nodes, ComponentType.Section).length, 0);
});

test('a settings-only bot home keeps the Settings button', async () => {
 const ctx = await fixtureContext({ ...fleetData([]), settings: mainBotData().settings });
 const nodes = nodesOf(home(ctx));
 const buttons = ofType(nodes, ComponentType.Button).map((node) => node.custom_id);

 assert.ok(textOf(nodes).includes(ctx.t.panel.empty()));
 assert.equal(ofType(nodes, ComponentType.StringSelect).length, 0);
 assert.deepEqual(buttons, [ctx.plugin.getRoute(HelpRoute.Settings, 's1')]);
 assert.equal(
  ofType(nodesOf(home(await fixtureContext(fleetData([])))), ComponentType.Button).length,
  0,
 );
});

test('home shows no icon while an emote has no id', async () => {
 const base = await fixtureContext(mainBotData());
 const ctx = {
  ...base,
  emotes: { ...base.emotes, get: (name: string) => ({ id: null, name, animated: false }) },
 } as typeof base;
 const lines = textOf(nodesOf(home(ctx))).split('\n');
 const heading = textOf(nodesOf(settingsIndex(ctx).container));

 ctx.catalog.topics.forEach(({ topic }) => {
  assert.ok(
   lines.some((line) => line.startsWith(`**${ctx.t.topics[topic]()}**`)),
   topic,
  );
  assert.ok(!lines.some((line) => line.includes(`${topicIcon[topic]} `)), topic);
 });
 assert.ok(heading.includes('\n## Settings'));
});

test('the home summary counts in singular and drops an empty right-click count', async () => {
 const base = await fixtureContext(mainBotData());
 const summaryOf = (slashCount: number, contextCount: number) =>
  textOf(nodesOf(home({ ...base, catalog: { ...base.catalog, slashCount, contextCount } })));

 assert.ok(summaryOf(1, 0).includes('Pick a topic. 1 command.'));
 assert.ok(summaryOf(2, 1).includes('Pick a topic. 2 commands, 1 right-click.'));
});

test('a settings-only topic joins the landing and the select, an empty one does not', async () => {
 const ctx = await fixtureContext(settingsOnlyData());
 const nodes = nodesOf(home(ctx));
 const [select] = ofType(nodes, ComponentType.StringSelect);
 const values = select!.options!.map((option) => option.value);

 assert.ok(textOf(nodes).includes('**Utility** `2 settings` welcome, goodbye'));
 assert.ok(!textOf(nodes).includes('**Vote**'));
 assert.deepEqual(values, ['utility', 'other']);
 assert.equal(
  select!.options!.find((option) => option.value === 'utility')!.description,
  'welcome, goodbye',
 );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ComponentType } from 'discord-api-types/v10';

import { HelpView, blankSession } from '../Classes/HelpSession.js';
import type { HelpPanelData } from '../Classes/HelpTypes.js';
import { HelpRoute } from '../Classes/Routes.js';
import { HelpTopic } from '../Classes/Topics.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import { EntryKind } from '../Util/catalog.js';
import {
 fixtureContext,
 fleetData,
 mainBotData,
 nodesOf,
 settingsOnlyData,
 type FixtureNode,
} from '../Util/helpFixture.js';

import topic from './topic.js';

const render = async (data: HelpPanelData, at: HelpTopic, topicPage = 1) => {
 const ctx = await fixtureContext(data, {
  ...blankSession,
  view: HelpView.Topic,
  topic: at,
  topicPage,
 });
 const view = topic(ctx);

 return { ctx, view, nodes: nodesOf(view.container) };
};

const sectionsOf = (nodes: FixtureNode[]): FixtureNode[] =>
 nodes.filter((node) => node.type === ComponentType.Section);

const sectionText = (section: FixtureNode): string => section.components![0]!.content!;

const buttonsOf = (nodes: FixtureNode[]): FixtureNode[] =>
 nodes.filter((node) => node.type === ComponentType.Button);

const tenCommands = fleetData(Array.from({ length: 10 }, (_, index) => `extra-${index}`));

test('topic labels are keyed by the topic values themselves', () => {
 assert.deepEqual(Object.keys(en.topics).sort(), Object.values(HelpTopic).sort());
});

test('topic pages hold at most 8 cards and page the rest', async () => {
 const first = await render(tenCommands, HelpTopic.Other);
 const second = await render(tenCommands, HelpTopic.Other, 2);

 assert.equal(first.view.pages, 2);
 assert.equal(sectionsOf(first.nodes).length, 8);
 assert.equal(sectionsOf(second.nodes).length, 2);
 assert.ok(buttonsOf(first.nodes).some((button) => button.label === 'Page 1/2'));
 assert.ok(first.nodes.length <= 40);
 assert.deepEqual(
  sectionsOf(second.nodes).map((section) => section.accessory!.custom_id),
  [8, 9].map((index) => first.ctx.plugin.getRoute(HelpRoute.Open, 's1', index)),
 );
 assert.ok(
  first.nodes.some((node) => node.content?.startsWith(`-# Help › ${first.ctx.t.topics.other()}`)),
 );
});

test('topic cards use mentions only for commands without subcommands', async () => {
 const info = await render(mainBotData(), HelpTopic.Info);
 const texts = sectionsOf(info.nodes).map(sectionText);
 const card = (start: string) => texts.find((text) => text.startsWith(start)) ?? '';

 assert.ok(card('**/info**').includes('-# 8 subcommands'));
 assert.ok(texts.every((text) => !text.includes('</info')));
 assert.ok(card('</ping:1>').includes('-# 1 option'));
 assert.ok(card('</plugins:1>').includes(`-# ${info.ctx.t.topic.noOptions()}`));

 const mod = await render(mainBotData(), HelpTopic.Moderation);
 assert.ok(
  sectionsOf(mod.nodes)
   .map(sectionText)
   .includes('**/mod**\nManage mod for this server and its members\n-# 52 subcommands in 9 groups'),
 );

 const fun = await render(mainBotData(), HelpTopic.Fun);
 const actions = fun.ctx.catalog.entries.find((entry) => entry.kind === EntryKind.RpActions)!;
 const verbs = actions.views.reduce((total, view) => total + view.leaves.length, 0);
 assert.ok(sectionsOf(fun.nodes).map(sectionText).includes(`**RP actions**\n-# ${verbs} actions`));
});

test('right-click entries appear as text, not cards', async () => {
 const info = await render(mainBotData(), HelpTopic.Info);
 const block = info.nodes.find((node) => node.content?.startsWith('**Right-click**'));

 assert.ok(sectionsOf(info.nodes).every((section) => !sectionText(section).includes('View Raw')));
 assert.ok(block?.content?.includes(`View Raw: ${info.ctx.t.topic.onMessage()}`));

 const channels = await render(mainBotData(), HelpTopic.Channels);
 assert.ok(
  channels.nodes.some((node) =>
   node.content?.includes(`Open Ticket: ${channels.ctx.t.topic.onUser()}`),
  ),
 );
});

test('the topic Settings button only appears with matching settings', async () => {
 const settingsId = (ctx: { plugin: { getRoute: (...args: string[]) => string } }) =>
  ctx.plugin.getRoute(HelpRoute.Settings, 's1');
 const has = (rendered: Awaited<ReturnType<typeof render>>) =>
  buttonsOf(rendered.nodes).some((button) => button.custom_id === settingsId(rendered.ctx));

 assert.ok(has(await render(mainBotData(), HelpTopic.Moderation)));
 assert.ok(!has(await render(fleetData(['ticket', 'tag']), HelpTopic.Channels)));
 assert.ok(
  !has(await render({ ...tenCommands, settings: mainBotData().settings }, HelpTopic.Other)),
 );
});

const textOf = (nodes: FixtureNode[]): string =>
 nodes
  .filter((node) => node.type === ComponentType.TextDisplay)
  .map((node) => node.content)
  .join(' ');

test('a topic page lists the settings mapped to it', async () => {
 const utility = await render(mainBotData(), HelpTopic.Utility);
 const mentions = ['general', 'channels', 'roles', 'messages', 'limits']
  .map((name) => `</settings utility ${name}:1>`)
  .join(', ');

 assert.ok(textOf(utility.nodes).includes(`**Settings** · ${mentions}`));

 const moderation = await render(mainBotData(), HelpTopic.Moderation);
 const mapped = moderation.ctx.data.settings.filter((entry) =>
  ['moderation', 'automation', 'logs'].includes(entry.category),
 ).length;

 assert.ok(textOf(moderation.nodes).includes(` +${mapped - 6}`));
 assert.ok(!textOf(moderation.nodes).includes('</settings utility'));
});

test('a topic with only settings renders them with its Settings button', async () => {
 const utility = await render(settingsOnlyData(), HelpTopic.Utility);
 const settingsId = utility.ctx.plugin.getRoute(HelpRoute.Settings, 's1');

 assert.equal(sectionsOf(utility.nodes).length, 0);
 assert.ok(
  textOf(utility.nodes).includes(
   '**Settings** · </settings utility welcome:1>, </settings utility goodbye:1>',
  ),
 );
 assert.ok(buttonsOf(utility.nodes).some((button) => button.custom_id === settingsId));

 const vote = await render(settingsOnlyData(), HelpTopic.Vote);
 assert.ok(textOf(vote.nodes).includes(vote.ctx.t.panel.empty()));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ComponentType } from 'discord-api-types/v10';

import { EmoteName } from '../../../Classes/EmoteName.js';
import { textEmote } from '../../settings/Util/settingsEmotes.js';
import { HelpView, blankSession, type SessionEntry } from '../Classes/HelpSession.js';
import { settingsFullName, type HelpPanelData } from '../Classes/HelpTypes.js';
import { HelpRoute } from '../Classes/Routes.js';
import {
 fixtureContext,
 fleetData,
 mainBotData,
 nodesOf,
 settingsOnlyData,
 type FixtureNode,
} from '../Util/helpFixture.js';
import type { PanelView, ViewContext } from '../Util/render.js';

import home from './home.js';
import settingsArea from './settingsArea.js';
import settingsIndex from './settingsIndex.js';

const render = async (
 view: (ctx: ViewContext) => PanelView,
 data: HelpPanelData,
 session: Partial<SessionEntry> = {},
) => {
 const ctx = await fixtureContext(data, { ...blankSession, ...session });
 const panel = view(ctx);

 return { ctx, panel, nodes: nodesOf(panel.container) };
};

const ofType = (nodes: FixtureNode[], type: ComponentType): FixtureNode[] =>
 nodes.filter((node) => node.type === type);

const textOf = (nodes: FixtureNode[]): string =>
 ofType(nodes, ComponentType.TextDisplay)
  .map((node) => node.content)
  .join('\n');

const labels = (nodes: FixtureNode[]): string[] =>
 ofType(nodes, ComponentType.Button).map((node) => node.label ?? '');

const customIds = (nodes: FixtureNode[]): string[] =>
 ofType(nodes, ComponentType.Button).map((node) => node.custom_id ?? '');

const assertLimits = (nodes: FixtureNode[]) => {
 const ids = nodes.flatMap((node) => (node.custom_id ? [node.custom_id] : []));

 assert.ok(nodes.length <= 40, `${nodes.length} components`);
 assert.ok(textOf(nodes).length <= 4000, `${textOf(nodes).length} characters`);
 assert.equal(new Set(ids).size, ids.length);
 assert.ok(ids.every((id) => id.length <= 100));
 ofType(nodes, ComponentType.StringSelect).forEach((select) => {
  assert.ok(select.options!.length >= 1 && select.options!.length <= 25);
  assert.ok(
   select.options!.every(
    (option) => option.label.length <= 25 && (option.description ?? '').length <= 50,
   ),
  );
 });
};

const withSettings = (data: HelpPanelData, category: string, count: number): HelpPanelData => ({
 ...data,
 settings: Array.from({ length: count }, (_, index) => ({
  category,
  name: `setting-${index}`,
  description: `Configure setting ${index}`,
  fullName: settingsFullName(category, `setting-${index}`),
 })),
});

test('settings index lists every category once with a select', async () => {
 const data = mainBotData();
 const { ctx, nodes } = await render(settingsIndex, data, { view: HelpView.Settings });
 const text = textOf(nodes);
 const categories = [...new Set(data.settings.map((entry) => entry.category))];
 const [select] = ofType(nodes, ComponentType.StringSelect);

 assert.ok(text.includes('-# Help › Settings'));
 assert.ok(text.includes(`## ${textEmote(ctx.emotes.get(EmoteName.Settings))} Settings`));
 ['Utility', 'Moderation', 'Logs'].forEach((label) =>
  assert.equal(text.split(`**${label}**`).length - 1, 1, label),
 );
 assert.ok(!text.includes('**logs**'));
 assert.ok(text.includes('**Moderation** `5` general, channels, roles +2'));
 assert.ok(text.includes('**Utility** `6` general, channels, roles +3'));
 assert.equal(select!.custom_id, ctx.plugin.getRoute(HelpRoute.Area, 's1'));
 assert.deepEqual(
  select!.options!.map((option) => option.value),
  categories,
 );
 assert.ok(select!.options!.some((option) => option.label === 'Logs' && option.value === 'logs'));
 assert.deepEqual(labels(nodes), ['Home']);
 assertLimits(nodes);
});

test('a settings area lists mention lines and marks itself in the area select', async () => {
 const { ctx, nodes, panel } = await render(settingsArea, mainBotData(), {
  view: HelpView.Area,
  area: 'moderation',
 });
 const text = textOf(nodes);
 const [select] = ofType(nodes, ComponentType.StringSelect);

 assert.equal(panel.pages, 1);
 assert.ok(text.includes('-# Help › Settings › Moderation'));
 assert.ok(text.includes(`## ${textEmote(ctx.emotes.get(EmoteName.Settings))} Moderation`));
 assert.ok(text.includes('</settings moderation general:1> Configure general for moderation'));
 assert.equal(text.split('</settings moderation ').length - 1, 5);
 assert.equal(select!.custom_id, ctx.plugin.getRoute(HelpRoute.Area, 's1'));
 assert.equal(select!.options!.length, 12);
 assert.deepEqual(
  select!.options!.filter((option) => option.default).map((option) => option.value),
  ['moderation'],
 );
 assertLimits(nodes);
});

test('the logs area reads Logs', async () => {
 const { nodes } = await render(settingsArea, mainBotData(), { view: HelpView.Area, area: 'logs' });

 assert.ok(textOf(nodes).includes('-# Help › Settings › Logs'));
 assert.ok(textOf(nodes).includes('</settings logs general:1>'));
});

test('a settings area pages at 25 entries', async () => {
 const data = withSettings(mainBotData(), 'moderation', 30);
 const first = await render(settingsArea, data, { area: 'moderation' });
 const second = await render(settingsArea, data, { area: 'moderation', page: 2 });
 const mentions = (nodes: FixtureNode[]) =>
  textOf(nodes).split('</settings moderation ').length - 1;

 assert.equal(first.panel.pages, 2);
 assert.equal(mentions(first.nodes), 25);
 assert.equal(mentions(second.nodes), 5);
 assert.ok(textOf(second.nodes).includes('</settings moderation setting-29:1>'));
 assert.ok(!textOf(second.nodes).includes('</settings moderation setting-24:1>'));
 assert.ok(labels(first.nodes).includes('Page 1/2'));
 assert.ok(labels(second.nodes).includes('Page 2/2'));
 assert.deepEqual(labels(first.nodes).slice(-3), ['Back', 'Home', 'Commands']);
 assertLimits(first.nodes);
 assertLimits(second.nodes);
});

test('a settings area with long lines pages by length and clips nothing', async () => {
 const long = 'Configure a very long setting description that keeps going '.repeat(2).trim();
 const base = withSettings(mainBotData(), 'moderation', 25);
 const data = {
  ...base,
  settings: base.settings.map((entry) => ({ ...entry, description: long })),
 };
 const pages = await Promise.all(
  [1, 2, 3].map((page) => render(settingsArea, data, { area: 'moderation', page })),
 );
 const seen = pages
  .slice(0, pages[0]!.panel.pages)
  .flatMap(({ nodes }) => textOf(nodes).match(/<\/settings moderation setting-\d+:1>/g) ?? []);

 assert.ok(pages[0]!.panel.pages > 1);
 assert.equal(seen.length, 25);
 assert.equal(new Set(seen).size, 25);
 pages.forEach(({ nodes }) => {
  assert.ok(!textOf(nodes).includes('…'));
  assertLimits(nodes);
 });
});

test('a settings area clamps an out-of-range page to the last one', async () => {
 const data = withSettings(mainBotData(), 'moderation', 30);
 const { nodes, panel } = await render(settingsArea, data, { area: 'moderation', page: 99 });

 assert.equal(panel.pages, 2);
 assert.ok(labels(nodes).includes('Page 2/2'));
 assert.ok(textOf(nodes).includes('</settings moderation setting-29:1>'));
 assertLimits(nodes);
});

test('the Commands button needs a mapped topic with commands', async () => {
 const commandsId = (ctx: ViewContext) => ctx.plugin.getRoute(HelpRoute.Commands, 's1');
 const mapped = await render(settingsArea, mainBotData(), { area: 'moderation' });
 const unmapped = await render(settingsArea, withSettings(mainBotData(), 'custom', 3), {
  area: 'custom',
 });
 const fleet = await render(settingsArea, withSettings(fleetData(['ping']), 'moderation', 3), {
  area: 'moderation',
 });

 assert.ok(customIds(mapped.nodes).includes(commandsId(mapped.ctx)));
 assert.ok(!customIds(unmapped.nodes).includes(commandsId(unmapped.ctx)));
 assert.ok(textOf(unmapped.nodes).includes('</settings custom setting-0:1>'));
 assert.ok(!customIds(fleet.nodes).includes(commandsId(fleet.ctx)));
 assert.deepEqual(labels(fleet.nodes), ['Back', 'Home']);
});

test('settings views without settings render the empty notice and no select', async () => {
 const views = [
  await render(settingsIndex, fleetData(['ping'])),
  await render(settingsArea, fleetData(['ping']), { area: 'moderation' }),
  await render(settingsArea, mainBotData(), { area: null }),
  await render(settingsArea, mainBotData(), { area: 'nope' }),
 ];

 views.forEach(({ ctx, nodes }) => {
  assert.ok(textOf(nodes).includes(ctx.t.panel.empty()));
  assert.equal(ofType(nodes, ComponentType.StringSelect).length, 0);
  assert.deepEqual(labels(nodes), ['Home']);
 });
});

test('a bot without settings has no Settings button on home', async () => {
 const bare = await fixtureContext(
  fleetData(Array.from({ length: 10 }, (_, index) => `extra-${index}`)),
 );
 const main = await fixtureContext(mainBotData());
 const settingsId = (ctx: ViewContext) => ctx.plugin.getRoute(HelpRoute.Settings, 's1');

 assert.equal(bare.catalog.flat, false);
 assert.ok(!customIds(nodesOf(home(bare))).includes(settingsId(bare)));
 assert.ok(customIds(nodesOf(home(main))).includes(settingsId(main)));
});

test('the Commands button skips a topic that only has settings', async () => {
 const utility = await render(settingsArea, settingsOnlyData(), { area: 'utility' });

 assert.ok(
  !customIds(utility.nodes).includes(utility.ctx.plugin.getRoute(HelpRoute.Commands, 's1')),
 );
});

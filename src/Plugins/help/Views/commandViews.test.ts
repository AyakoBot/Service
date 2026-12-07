import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ApplicationCommandOptionType, ComponentType } from 'discord-api-types/v10';

import { HelpView, blankSession, type SessionEntry } from '../Classes/HelpSession.js';
import { normalizeCommands, type HelpPanelData } from '../Classes/HelpTypes.js';
import { HelpRoute } from '../Classes/Routes.js';
import { EntryKind } from '../Util/catalog.js';
import {
 fixtureContext,
 fleetData,
 group as groupOption,
 guildBotData,
 mainBotData,
 nodesOf,
 slash,
 subcommand,
 type FixtureNode,
} from '../Util/helpFixture.js';
import type { PanelView, ViewContext } from '../Util/render.js';

import command from './command.js';
import group from './group.js';
import leaf from './leaf.js';
import rpActions from './rpActions.js';

const render = async (
 view: (ctx: ViewContext) => PanelView,
 data: HelpPanelData,
 session: Partial<SessionEntry>,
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

const panelData = (commands: Parameters<typeof normalizeCommands>[0]): HelpPanelData => ({
 surface: normalizeCommands(commands),
 settings: [],
 botId: '1',
 botName: 'Ayako',
 degraded: false,
});

test('/mod lists one line per group and a group select with every group', async () => {
 const { ctx, nodes } = await render(command, mainBotData(), {
  view: HelpView.Command,
  path: 'mod',
 });
 const text = textOf(nodes);
 const [select] = ofType(nodes, ComponentType.StringSelect);

 assert.ok(text.includes('-# Help › Moderation › /mod'));
 assert.ok(text.includes('## /mod\n'));
 assert.ok(text.includes('-# 52 subcommands in 9 groups. Pick a group for usage.'));
 assert.ok(text.includes('`ban` 8: add, remove, temp +5'));
 assert.ok(text.includes('`nick` 4: set, reset, freeze +1'));
 assert.equal(text.split('\n').filter((line) => /^`\w+` \d+: /.test(line)).length, 9);
 assert.ok(!text.includes('</'));
 assert.equal(select!.custom_id, ctx.plugin.getRoute(HelpRoute.Group, 's1'));
 assert.deepEqual(
  select!.options!.map((option) => option.value),
  Array.from({ length: 9 }, (_, index) => String(index)),
 );
 assert.equal(select!.options![0]!.label, 'ban');
 assert.deepEqual(labels(nodes), ['Back', 'Home', 'Share']);
 assertLimits(nodes);
});

test('a command with only direct subcommands lists them as the General group', async () => {
 const commandPage = await render(command, mainBotData(), { path: 'info' });
 const groupPage = await render(group, mainBotData(), { path: 'info', group: 'info' });

 assert.ok(textOf(commandPage.nodes).includes('`General` 8: user, server, role +5'));
 assert.equal(ofType(groupPage.nodes, ComponentType.StringSelect).length, 1);
 assert.ok(textOf(groupPage.nodes).includes('-# Help › Info › /info › General'));
 assert.ok(textOf(groupPage.nodes).includes('</info user:1>'));
});

test('a group page lists each leaf with its options and both selects', async () => {
 const { ctx, nodes, panel } = await render(group, mainBotData(), {
  view: HelpView.Group,
  path: 'mod',
  group: 'mod mute',
 });
 const text = textOf(nodes);
 const [leaves, groups] = ofType(nodes, ComponentType.StringSelect);
 const muted = ['add', 'remove', 'temp', 'list', 'check', 'voice'];

 assert.equal(panel.pages, 1);
 assert.ok(text.includes('-# Help › Moderation › /mod › mute'));
 assert.ok(text.includes('## /mod mute\n'));
 assert.ok(text.includes('-# [option] is optional'));
 muted.forEach((name) =>
  assert.ok(
   text.includes(
    `</mod mute ${name}:1>\nManage ${name} for this server and its members\n-# user [reason]`,
   ),
   name,
  ),
 );
 assert.ok(!text.includes('</mod ban'));
 assert.equal(leaves!.custom_id, ctx.plugin.getRoute(HelpRoute.Leaf, 's1'));
 assert.equal(leaves!.placeholder, 'Show usage for a subcommand');
 assert.deepEqual(
  leaves!.options!.map((option) => [option.label, option.value]),
  muted.map((name, index) => [name, String(index)]),
 );
 assert.equal(groups!.custom_id, ctx.plugin.getRoute(HelpRoute.Group, 's1'));
 assert.equal(groups!.options!.length, 9);
 assert.deepEqual(
  groups!.options!.filter((option) => option.default).map((option) => option.label),
  ['mute'],
 );
 assert.deepEqual(labels(nodes), ['Back', 'Home', 'Share']);
 assertLimits(nodes);
});

test('a long group pages its leaves and keeps absolute leaf indices', async () => {
 const long = 'x'.repeat(100);
 const options = ['alpha', 'beta', 'gamma', 'delta'].map((name) => ({
  name,
  description: long,
  type: ApplicationCommandOptionType.String as const,
  required: false,
 }));
 const data = panelData([
  slash('big', [
   groupOption(
    'many',
    Array.from({ length: 25 }, (_, index) => ({
     ...subcommand(`leaf${index}`, options),
     description: long,
    })),
   ),
  ]),
 ]);
 const first = await render(group, data, { path: 'big', group: 'big many' });
 const second = await render(group, data, { path: 'big', group: 'big many', page: 2 });
 const values = (nodes: FixtureNode[]) =>
  ofType(nodes, ComponentType.StringSelect)[0]!.options!.map((option) => Number(option.value));
 const shown = [...values(first.nodes), ...values(second.nodes)];

 assert.equal(first.panel.pages, 2);
 assert.ok(textOf(first.nodes).length <= 3300);
 assert.deepEqual(
  shown,
  Array.from({ length: shown.length }, (_, index) => index),
 );
 assert.ok(values(second.nodes)[0]! > 0);
 assert.ok(labels(first.nodes).includes('Page 1/2'));
 assert.ok(labels(first.nodes).includes('Share'));
 assert.equal(ofType(first.nodes, ComponentType.StringSelect).length, 1);
 assertLimits(first.nodes);
 assertLimits(second.nodes);
});

test('/balance shows usage and options with descriptions', async () => {
 const { nodes } = await render(leaf, mainBotData(), { view: HelpView.Leaf, path: 'balance' });
 const text = textOf(nodes);

 assert.ok(text.includes('-# Help › Economy › /balance'));
 assert.ok(text.includes('## </balance:1>\nManage balance for this server and its members'));
 assert.ok(text.includes('**Usage**\n`/balance [user]`'));
 assert.ok(text.includes('**Options**\n`user` · User · optional\n-# The User this applies to'));
 assert.deepEqual(labels(nodes), ['Back', 'Home', 'Share']);
 assertLimits(nodes);
});

test('a subcommand page uses the leaf layout with its full path', async () => {
 const { nodes } = await render(leaf, mainBotData(), {
  path: 'mod ban add',
  group: 'mod ban',
 });
 const text = textOf(nodes);

 assert.ok(text.includes('-# Help › Moderation › /mod › ban › add'));
 assert.ok(text.includes('`/mod ban add user [reason]`'));
});

test('a command without options says so', async () => {
 const { ctx, nodes } = await render(leaf, mainBotData(), { path: 'plugins' });

 assert.ok(textOf(nodes).includes(`**Options**\n${ctx.t.options.noOptions()}`));
});

test('a long choices list is capped with +N', async () => {
 const choices = Array.from({ length: 25 }, (_, index) => ({
  name: `choice ${index}`.padEnd(100, 'v'),
  value: `${index}`,
 }));
 const data = panelData([
  slash('pick', [
   {
    name: 'mode',
    description: 'The mode',
    type: ApplicationCommandOptionType.String,
    required: true,
    choices,
   },
  ]),
 ]);
 const { nodes } = await render(leaf, data, { path: 'pick' });
 const line = textOf(nodes)
  .split('\n')
  .find((entry) => entry.startsWith('-# one of:'))!;

 assert.ok(line.endsWith('+15'));
 assert.ok(line.length < 1200);
 assertLimits(nodes);
});

test('unknown paths render the empty notice with Home', async () => {
 const views = [command, group, leaf];

 for (const view of views) {
  const { ctx, nodes } = await render(view, mainBotData(), {
   path: 'nope',
   group: 'mod ban add',
  });

  assert.ok(textOf(nodes).includes(ctx.t.panel.empty()));
  assert.deepEqual(labels(nodes), ['Home']);
  assert.equal(ofType(nodes, ComponentType.StringSelect).length, 0);
 }
});

test('RP actions lists all 75 verbs under the three commands', async () => {
 const { ctx, nodes } = await render(rpActions, mainBotData(), { view: HelpView.Rp });
 const text = textOf(nodes);
 const entry = ctx.catalog.entries.find((candidate) => candidate.kind === EntryKind.RpActions)!;
 const heads = text.split('\n').filter((line) => /^\*\*\/actions-\d+\*\*$/.test(line));

 assert.ok(text.includes('-# Help › Fun › RP actions'));
 assert.ok(text.includes('## RP actions'));
 assert.deepEqual(heads, ['**/actions-0**', '**/actions-1**', '**/actions-2**']);
 assert.equal(entry.views.length, 3);
 assert.equal(text.match(/`[a-z]+`/g)!.length, 75);
 assert.ok(text.includes('`angry` `awoo`'));
 assert.deepEqual(labels(nodes), ['Back', 'Home', 'Share']);
 assertLimits(nodes);
});

test('RP action commands are ordered numerically', async () => {
 const { nodes } = await render(rpActions, fleetData(['actions-10', 'actions-2', 'actions-1']), {
  view: HelpView.Rp,
 });

 assert.deepEqual(
  textOf(nodes)
   .split('\n')
   .filter((line) => line.startsWith('**/')),
  ['**/actions-1**', '**/actions-2**', '**/actions-10**'],
 );
});

test('RP actions also lists the top-level verbs as one chip block', async () => {
 const { ctx, nodes } = await render(rpActions, await guildBotData(), { view: HelpView.Rp });
 const text = textOf(nodes);
 const entry = ctx.catalog.entries.find((candidate) => candidate.kind === EntryKind.RpActions)!;
 const heads = text.split('\n').filter((line) => line.startsWith('**/'));

 assert.deepEqual(heads, ['**/actions-0**', '**/actions-1**', '**/actions-2**']);
 assert.ok(text.includes('`/angry` `/awoo` `/ayaya`'));
 assert.equal(text.match(/`\/[a-z]+`/g)!.length, entry.views.length - 3);
 assertLimits(nodes);
});

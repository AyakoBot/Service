import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HelpView, type SessionEntry } from '../Classes/HelpSession.js';
import type { HelpCommandView, HelpPanelData } from '../Classes/HelpTypes.js';
import { HelpTopic } from '../Classes/Topics.js';

import { buildCatalog } from './catalog.js';
import { fixtureContext, fleetData, guildBotData, mainBotData } from './helpFixture.js';
import { pageFor, resolvedPage } from './pageFor.js';

const shape = ({ view, topic, topicPage, path, group }: Partial<SessionEntry>) => ({
 view,
 topic,
 topicPage,
 path,
 group,
});

const pageOf = (data: HelpPanelData, target: HelpCommandView) =>
 shape(pageFor(buildCatalog(data), data.surface, target));

const at = (data: HelpPanelData, path: string) => pageOf(data, data.surface.byPath.get(path)!);

test('pageFor maps leaves, groups, parents, rp verbs and context menus', () => {
 const data = mainBotData();
 const menu = data.surface.contextMenus.find((view) => view.name === 'Open Ticket')!;
 const moderation = { topic: HelpTopic.Moderation, topicPage: 1 };

 assert.deepEqual(at(data, 'mod'), {
  view: HelpView.Command,
  ...moderation,
  path: 'mod',
  group: null,
 });
 assert.deepEqual(at(data, 'mod ban'), {
  view: HelpView.Group,
  ...moderation,
  path: 'mod ban',
  group: 'mod ban',
 });
 assert.deepEqual(at(data, 'mod ban add'), {
  view: HelpView.Leaf,
  ...moderation,
  path: 'mod ban add',
  group: 'mod ban',
 });
 assert.deepEqual(at(data, 'balance'), {
  view: HelpView.Leaf,
  topic: HelpTopic.Economy,
  topicPage: 1,
  path: 'balance',
  group: null,
 });
 assert.deepEqual(at(data, 'info'), {
  view: HelpView.Group,
  topic: HelpTopic.Info,
  topicPage: 1,
  path: 'info',
  group: 'info',
 });
 assert.deepEqual(at(data, 'info user'), {
  view: HelpView.Leaf,
  topic: HelpTopic.Info,
  topicPage: 1,
  path: 'info user',
  group: 'info',
 });
 assert.equal(at(data, 'actions-1').view, HelpView.Rp);
 assert.deepEqual(at(data, 'actions-0 hug'), {
  view: HelpView.Rp,
  topic: HelpTopic.Fun,
  topicPage: 1,
  path: null,
  group: null,
 });
 assert.deepEqual(pageOf(data, menu), {
  view: HelpView.Topic,
  topic: HelpTopic.Channels,
  topicPage: 1,
  path: null,
  group: null,
 });
});

test('pageFor sets the topic page that holds the entry', () => {
 const data = fleetData(Array.from({ length: 10 }, (_, index) => `c${index}`));

 assert.equal(at(data, 'c3').topicPage, 1);
 assert.equal(at(data, 'c9').topicPage, 2);
 assert.equal(at(data, 'c9').topic, HelpTopic.Other);
});

test('resolvedPage ignores case, a leading slash and context menu casing', async () => {
 const ctx = await fixtureContext(mainBotData());
 const resolved = (query: string) => {
  const page = resolvedPage(ctx, query);

  return { ...shape(page), notice: page.notice ?? null };
 };

 assert.deepEqual(resolved('Mod'), {
  view: HelpView.Command,
  topic: HelpTopic.Moderation,
  topicPage: 1,
  path: 'mod',
  group: null,
  notice: null,
 });
 assert.deepEqual(resolved('/mod ban add'), {
  view: HelpView.Leaf,
  topic: HelpTopic.Moderation,
  topicPage: 1,
  path: 'mod ban add',
  group: 'mod ban',
  notice: null,
 });
 assert.deepEqual(resolved('open ticket'), {
  view: HelpView.Topic,
  topic: HelpTopic.Channels,
  topicPage: 1,
  path: null,
  group: null,
  notice: null,
 });
 assert.deepEqual(resolved('Balance'), {
  view: HelpView.Leaf,
  topic: HelpTopic.Economy,
  topicPage: 1,
  path: 'balance',
  group: null,
  notice: null,
 });
});

test('an RP verb opens the RP page in both its subcommand and its top-level form', async () => {
 const rp = { view: HelpView.Rp, topic: HelpTopic.Fun, topicPage: 1 };

 for (const data of [mainBotData(), await guildBotData()]) {
  const ctx = await fixtureContext(data);

  ['awoo', '/awoo', 'hug'].forEach((query) => {
   const page = resolvedPage(ctx, query);

   assert.deepEqual({ view: page.view, topic: page.topic, topicPage: page.topicPage }, rp, query);
  });
 }
});

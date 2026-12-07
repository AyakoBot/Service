import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ComponentType } from 'discord-api-types/v10';

import HelpSession, { HelpView, blankSession, type SessionEntry } from '../Classes/HelpSession.js';
import type { HelpPanelData } from '../Classes/HelpTypes.js';
import { rpActionsName } from '../Classes/Topics.js';
import { buildCatalog, EntryKind, groupKey, groupsOf, isLeaf } from '../Util/catalog.js';
import {
 fixtureContext,
 fleetData,
 guildBotData,
 mainBotData,
 nodesOf,
 settingsOnlyData,
 type FixtureNode,
} from '../Util/helpFixture.js';

import fleet, { fleetPanel, type FleetCard } from './fleet.js';
import { panelOf, viewOf } from './index.js';

const maxComponents = 40;
const maxCharacters = 4000;
const maxOptions = 25;
const maxCustomId = 100;

interface Measure {
 components: number;
 characters: number;
 options: number;
}

const measure = (nodes: FixtureNode[]): Measure => {
 const selects = nodes.filter((node) => node.type === ComponentType.StringSelect);
 const characters = nodes.reduce(
  (sum, node) =>
   sum +
   (node.content ?? '').length +
   (node.label ?? '').length +
   (node.placeholder ?? '').length +
   (node.options ?? []).reduce(
    (inner, option) => inner + option.label.length + (option.description ?? '').length,
    0,
   ),
  0,
 );

 return {
  components: nodes.length,
  characters,
  options: Math.max(0, ...selects.map((select) => select.options!.length)),
 };
};

const assertBudget = (title: string, nodes: FixtureNode[]): Measure => {
 const measured = measure(nodes);

 assert.ok(measured.components <= maxComponents, `${title}: ${measured.components} components`);
 assert.ok(measured.characters <= maxCharacters, `${title}: ${measured.characters} characters`);
 assert.ok(measured.options <= maxOptions, `${title}: ${measured.options} options`);
 const ids = nodes.flatMap((node) => (node.custom_id ? [node.custom_id] : []));

 assert.equal(new Set(ids).size, ids.length, `${title}: duplicate custom_id`);
 ids.forEach((id) => assert.ok(id.length <= maxCustomId, `${title}: custom_id too long`));

 return measured;
};

const sessionsOf = (data: HelpPanelData) => {
 const catalog = buildCatalog(data);
 const sessions: { title: string; session: Partial<SessionEntry> }[] = [
  { title: 'home', session: {} },
  { title: 'settings', session: { view: HelpView.Settings } },
 ];

 catalog.topics.forEach(({ topic }) =>
  sessions.push({ title: `topic ${topic}`, session: { view: HelpView.Topic, topic } }),
 );
 catalog.entries.forEach((entry) => {
  const [top] = entry.views;

  if (entry.kind === EntryKind.RpActions) {
   sessions.push({ title: 'rp', session: { view: HelpView.Rp, path: rpActionsName } });
  }

  if (entry.kind !== EntryKind.Command || !top) return;

  if (isLeaf(top)) {
   sessions.push({
    title: `leaf ${top.fullName}`,
    session: { view: HelpView.Leaf, path: top.fullName },
   });

   return;
  }

  const groups = groupsOf(data.surface, top);

  if (groups.length > 1) {
   sessions.push({
    title: `command ${top.name}`,
    session: { view: HelpView.Command, path: top.name },
   });
  }

  groups.forEach((group) => {
   const key = groupKey(top, group);

   sessions.push({
    title: `group ${key}`,
    session: { view: HelpView.Group, path: top.name, group: key },
   });
   group.leaves.forEach((leaf) =>
    sessions.push({
     title: `leaf ${leaf.fullName}`,
     session: { view: HelpView.Leaf, path: leaf.fullName, group: key },
    }),
   );
  });
 });
 new Set(data.settings.map(({ category }) => category)).forEach((category) =>
  sessions.push({ title: `area ${category}`, session: { view: HelpView.Area, area: category } }),
 );

 return sessions;
};

const describe = (title: string, measured: Measure): string =>
 `${title}: ${measured.components} components, ${measured.characters} characters, ` +
 `select ${measured.options}`;

const notice = 'n'.repeat(100);
const sessionId = new HelpSession().create(blankSession);

const rendered = async (data: HelpPanelData, session: SessionEntry) => {
 const ctx = { ...(await fixtureContext(data, session)), sessionId };

 return { pages: viewOf[session.view](ctx).pages, nodes: nodesOf(panelOf(ctx)) };
};

const assertEveryPage = async (
 t: { diagnostic: (message: string) => void },
 data: HelpPanelData,
): Promise<number> => {
 let pageCount = 0;

 for (const { title, session } of sessionsOf(data)) {
  let pages = 1;

  for (let page = 1; page <= pages; page += 1) {
   const entry = { ...blankSession, ...session, page, topicPage: page, notice };
   const panel = await rendered(data, entry);
   const name = `${data.botName} ${title} p${page}/${panel.pages}`;

   t.diagnostic(describe(name, assertBudget(name, panel.nodes)));
   pages = panel.pages;
   pageCount += 1;
  }
 }

 return pageCount;
};

test('every page stays within Discord limits', async (t) => {
 const data = mainBotData();
 const base = await fixtureContext(data);
 const pageCount = await assertEveryPage(t, data);

 const flat = await fixtureContext(fleetData(['ping', 'balance']));
 const cards: FleetCard[] = Array.from({ length: 16 }, (_, index) => ({
  label: `Bot number ${index}`,
  blurb: 'A long description of what this bot does for the server and its members',
  url: `https://discord.com/oauth2/authorize?client_id=${index}`,
 }));

 const degraded = await rendered({ ...data, degraded: true }, { ...blankSession, notice });

 [
  ['degraded home', degraded.nodes],
  ['flat home', nodesOf(viewOf[HelpView.Home](flat).container)],
  ['fleet', nodesOf(fleet(base))],
  ['fleet 16', nodesOf(fleetPanel(base, cards))],
 ].forEach(([name, nodes]) =>
  t.diagnostic(describe(name as string, assertBudget(name as string, nodes as FixtureNode[]))),
 );
 assert.ok(pageCount > 50);
});

test('every page stays within Discord limits for a merged guild surface', async (t) => {
 const data = { ...(await guildBotData()), botName: 'Guild' };
 const pageCount = await assertEveryPage(t, data);
 const rp = await rendered(data, { ...blankSession, view: HelpView.Rp, notice });

 t.diagnostic(describe('guild rp', assertBudget('guild rp', rp.nodes)));
 assert.ok(pageCount > 50);
});

test('every page stays within Discord limits with a settings-only topic', async (t) => {
 assert.ok((await assertEveryPage(t, { ...settingsOnlyData(), botName: 'Settings' })) > 3);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ComponentType } from 'discord-api-types/v10';

import constants from '../../../Classes/Constants.js';
import { PluginBotKey } from '../../../Util/pluginBotKey.js';
import { FleetBot } from '../Classes/Commands.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import { fixtureContext, mainBotData, nodesOf, type FixtureNode } from '../Util/helpFixture.js';
import fleet, { fleetPanel } from '../Views/fleet.js';

const fleetKeys = ['Token', 'DevToken', ...Object.values(PluginBotKey)];

const withTokens = async (tokens: Record<string, string>, run: () => Promise<void>) => {
 const previous = Object.fromEntries(fleetKeys.map((key) => [key, process.env[key]]));

 fleetKeys.forEach((key) => delete process.env[key]);
 Object.assign(process.env, tokens);

 try {
  await run();
 } finally {
  fleetKeys.forEach((key) => {
   if (previous[key] === undefined) delete process.env[key];
   else process.env[key] = previous[key];
  });
 }
};

const tokenFor = (index: number): string =>
 `${Buffer.from(`10000000000000000${index}`).toString('base64')}.a.b`;

const fleetNodes = async () => nodesOf(fleet(await fixtureContext(mainBotData())));

test('the fleet view renders without any configured tokens', () =>
 withTokens({}, async () => {
  const nodes = await fleetNodes();
  const text = nodes.map((node) => node.content ?? '').join(' ');
  const links = nodes.filter((node) => node.type === ComponentType.Button);

  assert.ok(text.includes(`## ${en.fleet.title}`));
  assert.ok(text.includes('**Ayako**'));
  assert.ok(!text.includes('-# Help'));
  assert.deepEqual(
   links.map((node) => node.url),
   ['https://ayakobot.com/'],
  );
 }));

const buttonsOf = (nodes: FixtureNode[]) =>
 nodes.filter((node) => node.type === ComponentType.Button).map((node) => [node.label, node.url]);

const rowSizes = (nodes: FixtureNode[]) =>
 nodes
  .filter((node) => node.type === ComponentType.ActionRow)
  .map((node) => node.components!.length);

const fleetBudget = (nodes: FixtureNode[]) => {
 const text = nodes.map((node) => node.content ?? '').join('');

 assert.ok(nodes.length <= 40, `${nodes.length} components`);
 assert.ok(text.length <= 4000, `${text.length} characters`);
 assert.ok(!text.includes('…'));
};

test('the fleet view lists each live bot with a link button named after it', () =>
 withTokens(
  { Token: tokenFor(0), [PluginBotKey.Info]: tokenFor(1), [PluginBotKey.Rp]: tokenFor(2) },
  async () => {
   const nodes = await fleetNodes();
   const text = nodes.map((node) => node.content ?? '').join(' ');

   assert.ok(text.includes(`**Ayako Info** ${en.bots.info.blurb}`));
   assert.ok(text.includes(`**Ayako RP** ${en.bots.rp.blurb}`));
   assert.equal(nodes.filter((node) => node.type === ComponentType.Section).length, 0);
   assert.deepEqual(buttonsOf(nodes), [
    ['Ayako', constants.standard.botAddUrl('100000000000000000')],
    ['Ayako Info', constants.standard.botAddUrl('100000000000000001')],
    ['Ayako RP', constants.standard.botAddUrl('100000000000000002')],
    [en.fleet.website, 'https://ayakobot.com/'],
   ]);
   assert.deepEqual(rowSizes(nodes), [3, 1]);
  },
 ));

test('the full fleet stays inside the component budget', () =>
 withTokens(
  Object.fromEntries([
   ['Token', tokenFor(0)],
   ...Object.values(PluginBotKey).map((key, index) => [key, tokenFor(index + 1)]),
  ]),
  async () => {
   const nodes = await fleetNodes();

   assert.equal(buttonsOf(nodes).length, 12);
   assert.deepEqual(rowSizes(nodes), [5, 5, 1, 1]);
   fleetBudget(nodes);
  },
 ));

test('sixteen fleet bots fit the component and character budget', async () => {
 const bots = Array.from({ length: 16 }, (_, index) => ({
  label: `Ayako Synthetic Bot ${index}`,
  blurb:
   'A deliberately long description of what this bot does for a server and its members'.repeat(2),
  url: constants.standard.botAddUrl(`2000000000000000${index}`.padEnd(18, '0')),
 }));
 const nodes = nodesOf(fleetPanel(await fixtureContext(mainBotData()), bots));
 const text = nodes.map((node) => node.content ?? '').join(' ');

 bots.forEach((bot) => assert.ok(text.includes(`**${bot.label}** ${bot.blurb}`), bot.label));
 assert.deepEqual(
  buttonsOf(nodes).slice(0, 16),
  bots.map((bot) => [bot.label, bot.url]),
 );
 assert.deepEqual(rowSizes(nodes), [5, 5, 5, 1, 1]);
 fleetBudget(nodes);
});

test('the fleet labels are keyed by the fleet bot values themselves', () => {
 assert.deepEqual(Object.keys(en.bots).sort(), Object.values(FleetBot).sort());
});

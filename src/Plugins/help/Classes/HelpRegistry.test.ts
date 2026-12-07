import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';

import { interactions } from '../../rp/Constants/interactions.js';
import {
 mainBotCommands,
 mainBotData,
 readWith,
 stubPlugin,
 v2GuildCommands,
 v2GuildDescription,
} from '../Util/helpFixture.js';
import { gate } from '../Util/testGate.js';

test('a cold read asks Discord for everything at once', async () => {
 const together = gate(3);
 const { plugin } = stubPlugin();

 plugin.getInteractionAPI = async () =>
  ({
   botId: '2',
   applications: { getCurrent: () => together({ name: 'Ayako RP' }) },
   applicationCommands: {
    getGuildCommands: () => together([]),
    getGlobalCommands: () => together([]),
   },
  }) as never;

 const data = await plugin.help.read({
  id: '1',
  application_id: '2',
  token: 't',
  type: 2,
  guild_id: '9',
 } as never);

 assert.equal(data.botName, 'Ayako RP');
});

test('a guild read merges the guild list over the global list', async () => {
 const { data, errors } = await readWith(v2GuildCommands(), mainBotCommands());
 const names = data.surface.topLevel.map((view) => view.name);

 assert.equal(data.degraded, false);
 assert.deepEqual(errors, []);
 interactions.forEach((verb) => assert.ok(names.includes(verb.name), verb.name));
 ['mod', 'boosts', 'afk', 'actions-0', 'settings'].forEach((name) =>
  assert.ok(names.includes(name), name),
 );
 assert.equal(names.filter((name) => name === 'tag').length, 1);
 assert.equal(data.surface.byPath.get('tag')!.description, v2GuildDescription);
 assert.equal(data.surface.contextMenus.length, mainBotData().surface.contextMenus.length);
 assert.deepEqual(
  data.settings.map((entry) => entry.fullName),
  mainBotData().settings.map((entry) => entry.fullName),
 );
});

test('a failed guild read keeps the global list and marks the panel degraded', async () => {
 const { data, errors } = await readWith(
  new RequestHandlerError({ guildId: '9' }, 'down'),
  mainBotCommands(),
 );

 assert.equal(data.degraded, true);
 assert.deepEqual(errors, []);
 assert.ok(data.surface.byPath.has('mod'));
});

test('a failed global read keeps the guild list and marks the panel degraded', async () => {
 const { data } = await readWith(
  v2GuildCommands(),
  new RequestHandlerError({ applicationId: '1', guildId: undefined }, 'down'),
 );

 assert.equal(data.degraded, true);
 assert.ok(data.surface.byPath.has('boosts'));
});

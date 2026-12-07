import assert from 'node:assert/strict';
import { test } from 'node:test';

import { blankSession } from '../Classes/HelpSession.js';
import { contextFor } from './context.js';
import { mainBotData, stubPlugin } from './helpFixture.js';
import { gate } from './testGate.js';

test('the panel context loads the command list and the mentions at once', async () => {
 const together = gate(2);
 const { plugin } = stubPlugin();

 plugin.help.read = () => together(mainBotData());
 plugin.getInteractionAPI = async () =>
  ({ botId: '3', applicationCommands: { getGlobalCommands: () => together([]) } }) as never;

 const ctx = await contextFor.call(
  plugin,
  { id: '1', application_id: '3', token: 't', type: 2, guild_id: '9' } as never,
  's',
  blankSession,
 );

 assert.equal(ctx.session, blankSession);
 assert.ok(ctx.catalog.entries.length);
});

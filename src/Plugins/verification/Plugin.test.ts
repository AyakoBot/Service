import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { PluginName } from '../../Classes/abstracts/Plugin.js';
import type Client from '../../Classes/Client.js';

import VerificationPlugin from './Plugin.js';

const anyTable = new Proxy({}, { get: () => async () => [] });

const stubClient = () =>
 ({
  cache: { on: () => undefined, scheduleDb: undefined },
  db: { client: new Proxy({}, { get: () => anyTable }) },
 }) as unknown as Client;

describe('verification plugin wiring', () => {
 const plugin = new VerificationPlugin(stubClient());

 it('ships the builders its saved design field is made in', () => {
  assert.ok(plugin.dependencies.includes(PluginName.EmbedBuilder));
  assert.ok(plugin.dependencies.includes(PluginName.ComponentBuilder));
 });
});

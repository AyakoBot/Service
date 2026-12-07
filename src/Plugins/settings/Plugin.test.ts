import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ChannelType } from '@discordjs/core';

import { PluginName, SettingsCategory } from '../../Classes/abstracts/Plugin.js';
import type Client from '../../Classes/Client.js';
import buildCommandBody, { settingsCommandName } from '../../Util/buildCommandBody.js';
import AFKPlugin from '../afk/Plugin.js';

import { EditorType } from './EditorType.js';
import SettingsPlugin from './Plugin.js';

describe('settings log surface', () => {
 const client = { plugins: [] as unknown[] };
 const plugin = new SettingsPlugin(client as unknown as Client);
 client.plugins.push(plugin);

 it('sits under /settings logs as the settings subcommand', () => {
  const [entry] = plugin.getCommands().settings;

  assert.equal(entry?.category, SettingsCategory.Logging);
  assert.deepEqual(
   entry?.commands.map((command) => command.name),
   [PluginName.Settings],
  );
 });

 it('resolves its own schema from that subcommand name', () => {
  assert.equal(plugin.resolveSchema(PluginName.Settings)?.schema, plugin.settingsSchema);
 });

 it('edits the one text channel the log reads', () => {
  const fields = plugin.settingsSchema?.groups.flatMap((group) => group.fields);

  assert.deepEqual(
   fields?.map((field) => [field.column, field.editor, field.channelTypes]),
   [['channel', EditorType.Channel, [ChannelType.GuildText]]],
  );
 });
});

describe('settings log registration', () => {
 const client = {
  plugins: [] as unknown[],
  cache: { on: () => undefined, scheduleDb: undefined },
 };
 const afk = new AFKPlugin(client as unknown as Client);
 client.plugins.push(afk, new SettingsPlugin(client as unknown as Client));

 const settingsGroups = (only?: unknown) => {
  const bodies = buildCommandBody.call(
   client as unknown as Client,
   only as Client['plugins'][number] | undefined,
  );
  const settings = bodies.find((body) => body.name === settingsCommandName);

  return ((settings?.options ?? []) as { name: string }[]).map((option) => option.name).sort();
 };

 it('ships the logs group on the main bot', () => {
  assert.deepEqual(settingsGroups(), ['general', SettingsCategory.Logging]);
 });

 it('keeps it off a fleet bot that only depends on settings', () => {
  assert.deepEqual(settingsGroups(afk), ['general']);
 });
});

import {
 SlashCommandBuilder,
 SlashCommandSubcommandGroupBuilder,
 type SlashCommandSubcommandBuilder,
} from '@discordjs/builders';
import {
 ApplicationIntegrationType,
 InteractionContextType,
 PermissionFlagsBits,
 type RESTPostAPIChatInputApplicationCommandsJSONBody,
 type RESTPostAPIContextMenuApplicationCommandsJSONBody,
} from '@discordjs/core';

import { PluginName } from '../Classes/abstracts/Plugin.js';
import type Client from '../Classes/Client.js';

import resolvePluginDependencies from './resolvePluginDependencies.js';
import universalCommands from './universalCommands.js';

export const settingsCommandName = 'settings';
export const modCommandName = 'mod';

const buildSettingsCommand = (plugins: Client['plugins']) => {
 const command = new SlashCommandBuilder()
  .setName(settingsCommandName)
  .setDescription('Configure ayako for this server')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

 const byCategory = new Map<string, SlashCommandSubcommandBuilder[]>();

 plugins.forEach((plugin) => {
  plugin.getCommands().settings.forEach((entry) => {
   const key = entry.category ?? 'general';
   byCategory.set(key, [...(byCategory.get(key) ?? []), ...entry.commands]);
  });
 });

 if (!byCategory.size) return null;

 byCategory.forEach((subcommands, category) => {
  const group = new SlashCommandSubcommandGroupBuilder()
   .setName(category)
   .setDescription(`${category} settings`);

  subcommands.forEach((sub) => group.addSubcommand(sub));
  command.addSubcommandGroup(group);
 });

 return command;
};

const buildModCommand = (plugins: Client['plugins']) => {
 const entries = plugins.flatMap((plugin) => plugin.getCommands().mod ?? []);
 if (!entries.length) return null;

 const command = new SlashCommandBuilder()
  .setName(modCommandName)
  .setDescription('Moderation Commands')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setContexts([InteractionContextType.Guild])
  .setIntegrationTypes([ApplicationIntegrationType.GuildInstall]);

 entries.forEach((entry) => {
  if (entry instanceof SlashCommandSubcommandGroupBuilder) command.addSubcommandGroup(entry);
  else command.addSubcommand(entry);
 });

 return command;
};

const buildCommandBody = function (
 this: Client,
 only?: Client['plugins'][number],
): (
 | RESTPostAPIChatInputApplicationCommandsJSONBody
 | RESTPostAPIContextMenuApplicationCommandsJSONBody
)[] {
 const selected = only ? resolvePluginDependencies.call(this, only) : this.plugins;
 const settingsSources = only
  ? selected.filter((plugin) => plugin === only || plugin.settingName !== PluginName.Settings)
  : selected;

 const standalone = selected.flatMap((plugin) => plugin.getCommands().commands);

 const bodies = [buildSettingsCommand(settingsSources), buildModCommand(selected), ...standalone]
  .filter((command) => command !== null)
  .map((command) => command.toJSON());

 const names = new Set(bodies.map((body) => body.name));

 return [...bodies, ...universalCommands.call(this).filter((body) => !names.has(body.name))];
};

export default buildCommandBody;

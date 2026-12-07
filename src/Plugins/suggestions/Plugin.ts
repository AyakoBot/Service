import { decrypt } from '@ayako/utility';
import {
 SlashCommandBuilder,
 SlashCommandStringOption,
 SlashCommandSubcommandBuilder,
} from '@discordjs/builders';
import {
 ApplicationIntegrationType,
 InteractionContextType,
 PermissionFlagsBits,
 type GatewayDispatchEvents,
} from '@discordjs/core';

import Plugin, { PluginName, SettingsCategory } from '../../Classes/abstracts/Plugin.js';
import type Client from '../../Classes/Client.js';
import type { ActionCard } from '../../Util/dashboardAccess.js';
import { assertSchemaValid } from '../settings/SettingsSchema.js';

import { commandName } from './Classes/Routes.js';
import settingsSchema, { suggestionPlaceholders } from './Classes/settingsSchema.js';
import Suggestion, { type DashboardSuggestionArgs } from './Classes/Suggestion.js';
import SuggestionCleanup from './Classes/SuggestionCleanup.js';
import interactionCreate from './Events/InteractionCreate/index.js';
import en from './Language/en-GB.json' with { type: 'json' };

type Events = GatewayDispatchEvents.InteractionCreate;

type SuggestionsLanguage = typeof en;

export default class SuggestionsPlugin extends Plugin<Events, SuggestionsLanguage> {
 name = 'Suggestions';
 settingName = PluginName.Suggestions;
 dependencies = [PluginName.Settings];
 tableName = 'SuggestionSetting';
 placeholders = suggestionPlaceholders;

 customBotPerms = PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages;

 /* eslint-disable @typescript-eslint/naming-convention */
 languageFiles = {
  'en-GB': en,
 };

 eventHandlers = {
  INTERACTION_CREATE: (data) => {
   if (!this.isEnabled()) return;

   interactionCreate.call(this, data);
  },
 } as Plugin<Events, SuggestionsLanguage>['eventHandlers'];
 /* eslint-enable @typescript-eslint/naming-convention */

 cleanup = new SuggestionCleanup(this);

 settingsSchema = settingsSchema;

 constructor(client: Client) {
  super(client);

  assertSchemaValid(this.settingsSchema);

  this.client.cache.on('scheduleExpired', (key: unknown) =>
   this.cleanup.onScheduleExpired(String(key)),
  );
 }

 start = () => {
  this.cleanup.reconcile().catch((e: Error) => this.nonFatalError(e, 'reconcileSchedules'));
  this.syncMainCommand().catch((e: Error) => this.nonFatalError(e, 'syncMainCommand'));
 };

 api = async (guildId: string) => {
  const settings = await this.client.db.client.suggestionSetting.findFirst({
   where: { guild: guildId },
   select: { botToken: true },
  });

  return this.getAPI(guildId, settings?.botToken);
 };

 private tokenRows = () =>
  this.client.db.client.suggestionSetting.findMany({
   where: { botToken: { not: null } },
   select: { guild: true, botToken: true },
  });

 getEmojiSyncTokens = async (): Promise<string[]> => {
  const rows = await this.tokenRows();

  return [...new Set(rows.map((row) => row.botToken))].flatMap((cipher) => {
   if (!cipher) return [];
   try {
    return [decrypt(cipher)];
   } catch {
    return [];
   }
  });
 };

 invalidateToken = async (cipher: string): Promise<void> => {
  await this.client.db.client.suggestionSetting.updateMany({
   where: { botToken: cipher },
   data: { botToken: null },
  });
 };

 getCustomBotTargets = async (): Promise<Array<{ token: string; guildId: string }>> => {
  const rows = await this.tokenRows();

  return rows.flatMap((row) => {
   if (!row.botToken) return [];

   try {
    return [{ token: decrypt(row.botToken), guildId: row.guild }];
   } catch {
    return [];
   }
  });
 };

 onGuildRemoved = async (guildId: string) => {
  await this.client.db.client.suggestionSetting.deleteMany({ where: { guild: guildId } });
  await this.client.db.client.suggestion.deleteMany({ where: { guild: guildId } });
 };

 checkDashboardSuggestion = (args: DashboardSuggestionArgs): Promise<ActionCard> =>
  Suggestion.checkForDashboard(this, args);

 fileDashboardSuggestion = (args: DashboardSuggestionArgs): Promise<{ messageId: string }> =>
  Suggestion.fileForDashboard(this, args);

 syncMainCommand = async () => {
  const command = this.getCommands().commands.find((entry) => entry.name === commandName);
  if (!command) return;

  await this.client.getBaseAPI().applicationCommands.createGlobalCommand(command.toJSON(), {
   origin: this.name,
   reason: 'Registering the v3 suggest command on the main bot',
  });
 };

 getCommands = () => {
  const suggest = new SlashCommandBuilder()
   .setName(commandName)
   .setDescription('Send a suggestion to the suggestions channel')
   .setContexts([InteractionContextType.Guild])
   .setIntegrationTypes([ApplicationIntegrationType.GuildInstall])
   .addStringOption(
    new SlashCommandStringOption()
     .setName('content')
     .setDescription('Your suggestion')
     .setMaxLength(4000)
     .setRequired(true),
   );

  Suggestion.imageOptions.forEach((name) =>
   suggest.addStringOption(
    new SlashCommandStringOption()
     .setName(name)
     .setDescription('A link to an image to show on the suggestion')
     .setMaxLength(2048)
     .setRequired(false),
   ),
  );

  return {
   commands: [suggest],
   settings: [
    {
     category: SettingsCategory.Automation,
     commands: [
      new SlashCommandSubcommandBuilder()
       .setName(PluginName.Suggestions)
       .setDescription('Configure suggestions'),
     ],
    },
   ],
  };
 };
}

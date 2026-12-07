import type { SettingsLogSetting } from '@ayako/database';
import { SlashCommandSubcommandBuilder } from '@discordjs/builders';
import { ChannelType, GatewayDispatchEvents, PermissionFlagsBits } from '@discordjs/core';

import Plugin, {
 PluginName,
 SettingsCategory,
 type BaseLang,
} from '../../Classes/abstracts/Plugin.js';
import type Client from '../../Classes/Client.js';
import type { TranslatorType } from '../../Util/translator.js';

import { EditorType } from './EditorType.js';
import interactionCreate from './Events/InteractionCreate/index.js';
import en from './Language/en-GB.json' with { type: 'json' };
import {
 assertSchemaValid,
 type ResolvedSchema,
 type SettingsDelegate,
 type SettingsSchemaDef,
} from './SettingsSchema.js';
import { startSettingsBridge } from './Util/bridge.js';
import cutoverGate from './Util/cutoverGate.js';

type Events = GatewayDispatchEvents.InteractionCreate;
type APILanguage = typeof en;
type SettingsTranslator = TranslatorType<APILanguage> & { base: BaseLang };

enum SettingsLogGroup {
 Log = 'log',
}

export default class SettingsPlugin extends Plugin<Events, APILanguage> {
 name = 'Settings';
 settingName = PluginName.Settings;
 tableName = '';

 customBotPerms =
  PermissionFlagsBits.ViewChannel |
  PermissionFlagsBits.SendMessages |
  PermissionFlagsBits.EmbedLinks |
  PermissionFlagsBits.ReadMessageHistory;

 /* eslint-disable @typescript-eslint/naming-convention */
 languageFiles = {
  'en-GB': en,
 };
 /* eslint-enable @typescript-eslint/naming-convention */

 eventHandlers = {
  [GatewayDispatchEvents.InteractionCreate]: (data) => {
   if (!cutoverGate.call(this, data)) return; // TODO: remove

   interactionCreate.call(this, data);
  },
 } as Plugin<Events, APILanguage>['eventHandlers'];

 constructor(client: Client) {
  super(client);

  assertSchemaValid(this.settingsSchema);
 }

 onReady = async () => {
  await startSettingsBridge.call(this);
 };

 getCommands = () => ({
  commands: [],
  settings: [
   {
    category: SettingsCategory.Logging,
    commands: [
     new SlashCommandSubcommandBuilder()
      .setName(PluginName.Settings)
      .setDescription('Pick the channel that logs Dashboard design sends and edits'),
    ],
   },
  ],
 });

 settingsSchema: SettingsSchemaDef = {
  table: 'settingsLogSetting',
  rowKey: 'id',
  multiRow: false,
  title: (t: SettingsTranslator) => t.logSettings.name(),
  overviewDescription: (t: SettingsTranslator) => t.logSettings.desc(),
  rowLabel: (t: SettingsTranslator) => t.logSettings.name(),
  groups: [
   {
    id: SettingsLogGroup.Log,
    label: (t: SettingsTranslator) => t.logSettings.name(),
    fields: [
     {
      column: 'channel',
      editor: EditorType.Channel,
      channelTypes: [ChannelType.GuildText],
      label: (t: SettingsTranslator) => t.logSettings.channel.name(),
      description: (t: SettingsTranslator) => t.logSettings.channel.desc(),
     },
    ],
   },
  ],
 } satisfies SettingsSchemaDef<SettingsLogSetting, SettingsTranslator>;

 resolveSchema = (settingName: string): ResolvedSchema | null => {
  const plugin = this.client.plugins.find((p) => p.settingName === settingName);
  if (plugin?.settingsSchema) return { plugin, schema: plugin.settingsSchema };

  const owner = this.client.plugins.find(
   (p) => !!p.extraSchemas && Object.hasOwn(p.extraSchemas, settingName),
  );
  const schema = owner?.extraSchemas?.[settingName];
  if (!owner || !schema) return null;

  return { plugin: owner, schema };
 };

 tableClient = (table: string): SettingsDelegate =>
  (this.client.db.client as unknown as Record<string, SettingsDelegate>)[table];
}

export { EditorType } from './EditorType.js';

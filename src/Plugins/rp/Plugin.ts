import { GifSize, PresenceActivityType, type RPSetting } from '@ayako/database';
import { decrypt } from '@ayako/utility';
import {
 SlashCommandBuilder,
 SlashCommandSubcommandBuilder,
 SlashCommandUserOption,
} from '@discordjs/builders';
import {
 ApplicationIntegrationType,
 InteractionContextType,
 PermissionFlagsBits,
 type GatewayDispatchEvents,
} from '@discordjs/core';

import Plugin, {
 PluginName,
 SettingsCategory,
 type BaseLang,
} from '../../Classes/abstracts/Plugin.js';
import type Client from '../../Classes/Client.js';
import { EmoteName } from '../../Classes/EmoteName.js';
import { appIdOf } from '../../Util/appIdTokens.js';
import { customBotOnly } from '../../Util/botProfile.js';
import type { ButtonAction } from '../../Util/buttonActions.js';
import {
 MessagePlaceholder,
 renderPlaceholderList,
 withBasePlaceholders,
} from '../../Util/messagePlaceholders.js';
import { PluginBotKey } from '../../Util/pluginBotKey.js';
import { savedDesignField, type SavedDesignColumns } from '../../Util/savedRef.js';
import type { TranslatorType } from '../../Util/translator.js';
import { EditorType } from '../settings/Plugin.js';
import { assertSchemaValid, FieldArity, type SettingsSchemaDef } from '../settings/SettingsSchema.js';

import CommandInstaller from './Classes/CommandInstaller.js';
import RPCounts from './Classes/RPCounts.js';
import GifCache from './Classes/GifCache.js';
import { commandName, RPOption, RPRoute, RPSub } from './Classes/Routes.js';
import RPEngine from './Classes/RPEngine.js';
import { ACTIONS_COMMAND_PREFIX, interactions, type RPCommand } from './Constants/interactions.js';
import guildCreate from './Events/GuildCreate/index.js';
import interactionCreate from './Events/InteractionCreate/index.js';
import messageCreate from './Events/MessageCreate/index.js';
import en from './Language/en-GB.json' with { type: 'json' };
import { addActionOptions } from './Util/actionCommandOptions.js';
import { activeTransform } from './Util/activeTransform.js';
import answersInteraction from './Util/answersInteraction.js';
import {
 BotProfilePart,
 rpBotTokenTransform,
 rpPresenceEmojiTransform,
 rpProfileImageTransform,
 rpProfileVirtual,
 rpSecretTransform,
 storedCipher,
} from './Util/botOverride.js';

type Events =
 | GatewayDispatchEvents.GuildCreate
 | GatewayDispatchEvents.MessageCreate
 | GatewayDispatchEvents.InteractionCreate;

type RPLanguage = typeof en;
type RPTranslator = TranslatorType<RPLanguage> & { base: BaseLang };

type RPVirtualColumns = {
 design: string | null;
 profileNick: string | null;
 profileAvatar: string | null;
 profileBanner: string | null;
 profileBio: string | null;
};

const rpPlaceholders = withBasePlaceholders(
 MessagePlaceholder.Gif,
 MessagePlaceholder.Action,
 MessagePlaceholder.Text,
 MessagePlaceholder.Source,
 MessagePlaceholder.Targets,
 MessagePlaceholder.Count,
);

const designReserve = 8;

export const designColumns: SavedDesignColumns = { embed: 'embed', components: 'components' };

const slotLabels: [RPRoute, (t: RPTranslator) => string][] = [
 [RPRoute.Slot1, (t) => t.buttonActions.slot1()],
 [RPRoute.Slot2, (t) => t.buttonActions.slot2()],
 [RPRoute.Slot3, (t) => t.buttonActions.slot3()],
 [RPRoute.More, (t) => t.buttonActions.other()],
];

export enum RPGroups {
 General = 'general',
 Bot = 'bot',
 Presence = 'presence',
 Profile = 'profile',
}

const chunkSize = 25;

const actionSubcommand = (entry: RPCommand): SlashCommandSubcommandBuilder =>
 addActionOptions(
  new SlashCommandSubcommandBuilder().setName(entry.name).setDescription(entry.desc),
  entry,
 );

const actionsCommands = Array.from(
 { length: Math.ceil(interactions.length / chunkSize) },
 (_value, chunkIndex) => {
  const command = new SlashCommandBuilder()
   .setName(`${ACTIONS_COMMAND_PREFIX}${chunkIndex + 1}`)
   .setDescription('RP-Actions')
   .setContexts([InteractionContextType.Guild, InteractionContextType.PrivateChannel])
   .setIntegrationTypes([ApplicationIntegrationType.UserInstall]);

  interactions
   .slice(chunkIndex * chunkSize, chunkIndex * chunkSize + chunkSize)
   .forEach((entry) => command.addSubcommand(actionSubcommand(entry)));

  return command;
 },
);

export default class RPPlugin extends Plugin<Events, RPLanguage> {
 name = 'RP';
 settingName = PluginName.RP;
 dependencies = [PluginName.Settings];
 tableName = 'RPSetting';
 pilotGuilds = ['1518697272525979648', '298954459172700181'];

 placeholders = rpPlaceholders;

 buttonActions: ButtonAction[] = slotLabels.map(([route, label]) => ({
  route,
  label: async (guildId: string) => label(await this.t(guildId)),
 }));

 customBotPerms =
  PermissionFlagsBits.ViewChannel |
  PermissionFlagsBits.SendMessages |
  PermissionFlagsBits.EmbedLinks |
  PermissionFlagsBits.ReadMessageHistory |
  PermissionFlagsBits.ManageMessages;

 /* eslint-disable @typescript-eslint/naming-convention */
 languageFiles = {
  'en-GB': en,
 };

 eventHandlers = {
  GUILD_CREATE: (data) => {
   if (!this.isEnabled()) return;
   if (!this.isLiveFor(data.id)) return;

   guildCreate.call(this, data);
  },
  MESSAGE_CREATE: (data) => {
   if (!this.isEnabled()) return;
   if (!this.isLiveFor(data.guild_id ?? '')) return;

   messageCreate.call(this, data);
  },
  INTERACTION_CREATE: (data) => {
   if (!this.isEnabled()) return;
   if (!answersInteraction.call(this, data)) return;

   interactionCreate.call(this, data);
  },
 } as Plugin<Events, RPLanguage>['eventHandlers'];
 /* eslint-enable @typescript-eslint/naming-convention */

 gifs = new GifCache(this);

 engine = new RPEngine(this);

 counts = new RPCounts(this);

 installer = new CommandInstaller(this);

 constructor(client: Client) {
  super(client);

  const resolveAPI = this.getAPI;
  this.getAPI = async (guildId, overrideCipher) =>
   resolveAPI(guildId, overrideCipher ?? (await storedCipher.call(this, guildId)));
  this.pluginBotKey = PluginBotKey.Rp;
  assertSchemaValid(this.settingsSchema);
 }

 getEmojiSyncTokens = async (): Promise<string[]> =>
  (await this.overrideRows()).map((row) => row.token);

 invalidateToken = async (cipher: string): Promise<void> => {
  await this.client.db.client.rPSetting.updateMany({
   where: { botToken: cipher },
   data: { botToken: null },
  });
 };

 getCustomBotTargets = async (): Promise<Array<{ token: string; guildId: string }>> =>
  (await this.overrideRows()).map((row) => ({ token: row.token, guildId: row.guild }));

 getGuildCommands = async (guildId: string, botId: string) => {
  const row = (await this.overrideRows()).find((entry) => entry.guild === guildId);
  if (!row?.active || appIdOf(row.token) !== botId) return [];
  return this.installer.buildGuildCommands();
 };

 private overrideRows = async () => {
  const rows = await this.client.db.client.rPSetting.findMany({
   where: { botToken: { not: null } },
   select: { guild: true, botToken: true, active: true },
  });

  return rows.flatMap((row) => {
   if (!row.botToken) return [];
   try {
    return [{ guild: row.guild, active: row.active, token: decrypt(row.botToken) }];
   } catch {
    return [];
   }
  });
 };

 onGuildRemoved = async (guildId: string) => {
  await this.client.db.client.rPSetting.deleteMany({ where: { guild: guildId } });
 };

 getCommands = () => ({
  commands: [
   new SlashCommandBuilder()
    .setName(commandName)
    .setDescription('Allows Admins to manage RP-Commands and Users to block others')
    .setContexts([
     InteractionContextType.Guild,
     InteractionContextType.BotDM,
     InteractionContextType.PrivateChannel,
    ])
    .setIntegrationTypes([
     ApplicationIntegrationType.GuildInstall,
     ApplicationIntegrationType.UserInstall,
    ])
    .addSubcommand(
     new SlashCommandSubcommandBuilder()
      .setName(RPSub.Manager)
      .setDescription('Manage RP-Commands'),
    )
    .addSubcommand(
     new SlashCommandSubcommandBuilder()
      .setName(RPSub.Blocked)
      .setDescription('See Commands and Users you currently have blocked'),
    )
    .addSubcommand(
     new SlashCommandSubcommandBuilder()
      .setName(RPSub.Block)
      .setDescription('Block a Command or a User from using RP-Commands on you')
      .addUserOption(
       new SlashCommandUserOption()
        .setName(RPOption.User)
        .setDescription('The User')
        .setRequired(false),
      ),
    )
    .addSubcommand(
     new SlashCommandSubcommandBuilder()
      .setName(RPSub.Unblock)
      .setDescription('Unblock a Command or a User from using RP-Commands on you')
      .addUserOption(
       new SlashCommandUserOption()
        .setName(RPOption.User)
        .setDescription('The User')
        .setRequired(true),
      ),
    ),
   ...actionsCommands,
  ],
  settings: [
   {
    category: SettingsCategory.Fun,
    commands: [
     new SlashCommandSubcommandBuilder()
      .setName(PluginName.RP)
      .setDescription('Configure RP commands'),
    ],
   },
  ],
 });

 settingsSchema = {
  table: 'rPSetting',
  rowKey: 'id',
  multiRow: false,
  title: (t: RPTranslator) => t.settings.configTitle(),
  overviewDescription: (t: RPTranslator) => t.settings.overviewDescription(),
  rowLabel: (t: RPTranslator) => t.settings.configTitle(),
  groups: [
   {
    id: RPGroups.General,
    label: (t: RPTranslator) => t.settings.groups.general(),
    emote: EmoteName.Settings,
    fields: [
     {
      column: 'active',
      editor: EditorType.Boolean,
      headerToggle: true,
      label: (t: RPTranslator) => t.settings.fields.active(),
      description: (t: RPTranslator) => t.settings.descriptions.active(),
      transform: activeTransform,
     },
     {
      column: 'legacy',
      editor: EditorType.Boolean,
      label: (t: RPTranslator) => t.settings.fields.legacy(),
      description: (t: RPTranslator) => t.settings.descriptions.legacy(),
     },
     {
      column: 'editReplies',
      editor: EditorType.Boolean,
      label: (t: RPTranslator) => t.settings.fields.editReplies(),
      description: (t: RPTranslator) => t.settings.descriptions.editReplies(),
     },
     {
      column: 'gifSize',
      editor: EditorType.String,
      options: [
       { label: (t: RPTranslator) => t.settings.gifSizes.thumbnail(), value: GifSize.Thumbnail },
       { label: (t: RPTranslator) => t.settings.gifSizes.large(), value: GifSize.Large },
      ],
      label: (t: RPTranslator) => t.settings.fields.gifSize(),
      description: (t: RPTranslator) => t.settings.descriptions.gifSize(),
     },
     {
      column: 'design',
      editor: EditorType.SavedDesign,
      emote: EmoteName.Message,
      label: (t: RPTranslator) => t.settings.fields.design(),
      description: (t: RPTranslator) =>
       t.settings.descriptions.design({ list: renderPlaceholderList(rpPlaceholders) }),
      arity: FieldArity.Single,
      ...savedDesignField('rPSetting', designColumns, designReserve),
     },
     {
      column: 'prefix',
      editor: EditorType.String,
      label: (t: RPTranslator) => t.settings.fields.prefix(),
      description: (t: RPTranslator) => t.settings.descriptions.prefix(),
     },
    ],
   },
   {
    id: RPGroups.Bot,
    label: (t: RPTranslator) => t.settings.groups.bot(),
    fields: [
     {
      column: 'botToken',
      editor: EditorType.BotToken,
      emote: EmoteName.Lock,
      label: (t: RPTranslator) => t.settings.fields.botToken(),
      description: (t: RPTranslator) => t.settings.descriptions.botToken(),
      arity: FieldArity.Single,
      secret: true,
      transform: rpBotTokenTransform,
     },
     {
      column: 'botSecret',
      editor: EditorType.Token,
      emote: EmoteName.Lock,
      label: (t: RPTranslator) => t.settings.fields.botSecret(),
      description: (t: RPTranslator) => t.settings.descriptions.botSecret(),
      arity: FieldArity.Single,
      secret: true,
      transform: rpSecretTransform,
      showIf: customBotOnly(en.settings.reasons.customBotOnly),
     },
    ],
   },
   {
    id: RPGroups.Presence,
    label: (t: RPTranslator) => t.settings.groups.presence(),
    emote: EmoteName.Bot,
    fields: [
     {
      column: 'presenceType',
      editor: EditorType.PresenceActivityType,
      emote: EmoteName.Activity,
      label: (t: RPTranslator) => t.settings.fields.presenceType(),
      description: (t: RPTranslator) => t.settings.descriptions.presenceType(),
      arity: FieldArity.Single,
      showIf: customBotOnly(en.settings.reasons.customBotOnly),
      options: [
       {
        value: PresenceActivityType.Playing,
        label: (t: RPTranslator) => t.settings.options.playing(),
       },
       {
        value: PresenceActivityType.Listening,
        label: (t: RPTranslator) => t.settings.options.listening(),
       },
       {
        value: PresenceActivityType.Watching,
        label: (t: RPTranslator) => t.settings.options.watching(),
       },
       {
        value: PresenceActivityType.Competing,
        label: (t: RPTranslator) => t.settings.options.competing(),
       },
       {
        value: PresenceActivityType.Custom,
        label: (t: RPTranslator) => t.settings.options.custom(),
       },
      ],
     },
     {
      column: 'presenceText',
      editor: EditorType.String,
      emote: EmoteName.Message,
      label: (t: RPTranslator) => t.settings.fields.presenceText(),
      description: (t: RPTranslator) => t.settings.descriptions.presenceText(),
      showIf: (row) => ({
       ok: Boolean(row.botToken) && Boolean(row.presenceType),
       reason: row.botToken
        ? en.settings.reasons.presenceTypeUnset
        : en.settings.reasons.customBotOnly,
      }),
     },
     {
      column: 'presenceEmoji',
      editor: EditorType.String,
      emote: EmoteName.Emoji,
      transform: rpPresenceEmojiTransform,
      label: (t: RPTranslator) => t.settings.fields.presenceEmoji(),
      description: (t: RPTranslator) => t.settings.descriptions.presenceEmoji(),
      showIf: (row) => ({
       ok: Boolean(row.botToken) && row.presenceType === PresenceActivityType.Custom,
       reason: row.botToken
        ? en.settings.reasons.customStatusOnly
        : en.settings.reasons.customBotOnly,
      }),
     },
    ],
   },
   {
    id: RPGroups.Profile,
    label: (t: RPTranslator) => t.settings.groups.profile(),
    emote: EmoteName.Image,
    fields: [
     {
      column: 'profileNick',
      editor: EditorType.String,
      emote: EmoteName.Author,
      label: (t: RPTranslator) => t.settings.fields.profileNick(),
      description: (t: RPTranslator) => t.settings.descriptions.profileNick(),
      arity: FieldArity.Single,
      virtual: rpProfileVirtual(BotProfilePart.Nick),
     },
     {
      column: 'profileAvatar',
      editor: EditorType.String,
      emote: EmoteName.Avatar,
      label: (t: RPTranslator) => t.settings.fields.profileAvatar(),
      description: (t: RPTranslator) => t.settings.descriptions.profileAvatar(),
      arity: FieldArity.Single,
      transform: rpProfileImageTransform,
      virtual: rpProfileVirtual(BotProfilePart.Avatar),
     },
     {
      column: 'profileBanner',
      editor: EditorType.String,
      emote: EmoteName.Banner,
      label: (t: RPTranslator) => t.settings.fields.profileBanner(),
      description: (t: RPTranslator) => t.settings.descriptions.profileBanner(),
      arity: FieldArity.Single,
      transform: rpProfileImageTransform,
      virtual: rpProfileVirtual(BotProfilePart.Banner),
     },
     {
      column: 'profileBio',
      editor: EditorType.String,
      emote: EmoteName.Paragraph,
      label: (t: RPTranslator) => t.settings.fields.profileBio(),
      description: (t: RPTranslator) => t.settings.descriptions.profileBio(),
      arity: FieldArity.Single,
      multiline: true,
      virtual: rpProfileVirtual(BotProfilePart.Bio),
     },
    ],
   },
  ],
  guide: {
   title: (t: RPTranslator) => t.guide.title(),
   intro: (t: RPTranslator) => t.guide.intro(),
   advert: {
    text: (t: RPTranslator) => t.guide.advertText(),
    buttonLabel: (t: RPTranslator) => t.guide.advertButton(),
    emote: EmoteName.Command,
   },
   sections: [
    {
     id: RPGroups.General,
     label: (t: RPTranslator) => t.settings.groups.general(),
     emote: EmoteName.Settings,
     steps: [
      {
       column: 'active',
       label: (t: RPTranslator) => t.guide.enable(),
       required: true,
      },
      {
       column: 'legacy',
       label: (t: RPTranslator) => t.settings.fields.legacy(),
      },
      {
       column: 'gifSize',
       label: (t: RPTranslator) => t.settings.fields.gifSize(),
      },
      {
       column: 'prefix',
       label: (t: RPTranslator) => t.settings.fields.prefix(),
      },
     ],
    },
   ],
  },
 } satisfies SettingsSchemaDef<RPSetting & RPVirtualColumns, RPTranslator>;
}

import { PresenceActivityType, type VerificationSetting } from '@ayako/database';
import { decrypt } from '@ayako/utility';
import { SlashCommandSubcommandBuilder } from '@discordjs/builders';
import { ChannelType, PermissionFlagsBits, type GatewayDispatchEvents } from '@discordjs/core';

import Plugin, {
 PluginName,
 SettingsCategory,
 type BaseLang,
} from '../../Classes/abstracts/Plugin.js';
import type Client from '../../Classes/Client.js';
import { EmoteName } from '../../Classes/EmoteName.js';
import { customBotOnly } from '../../Util/botProfile.js';
import type { ButtonAction } from '../../Util/buttonActions.js';
import {
 assertDashboardAccess,
 resolveChannel,
 type ActionCard,
 type ActionResult,
} from '../../Util/dashboardAccess.js';
import {
 countPlaceholders,
 renderPlaceholderList,
 withServerPlaceholders,
} from '../../Util/messagePlaceholders.js';
import { PluginBotKey } from '../../Util/pluginBotKey.js';
import { savedDesignField, type SavedDesignColumns } from '../../Util/savedRef.js';
import type { TranslatorType } from '../../Util/translator.js';
import { EditorType } from '../settings/Plugin.js';
import {
 assertSchemaValid,
 FieldArity,
 type SettingsSchemaDef,
} from '../settings/SettingsSchema.js';
import { BridgeError } from '../settings/Util/bridgeGuard.js';

import BypassCommand from './Classes/BypassCommand.js';
import { VerificationRoute } from './Classes/Routes.js';
import Verification, { PanelOutcome } from './Classes/Verification.js';
import VerificationKicks from './Classes/VerificationKicks.js';
import guildMemberAdd from './Events/GuildMemberAdd/index.js';
import interactionCreate from './Events/InteractionCreate/index.js';
import en from './Language/en-GB.json' with { type: 'json' };
import {
 BotProfilePart,
 verificationBotTokenTransform,
 verificationPresenceEmojiTransform,
 verificationProfileImageTransform,
 verificationProfileVirtual,
} from './Util/botToken.js';

type Events = GatewayDispatchEvents.GuildMemberAdd | GatewayDispatchEvents.InteractionCreate;

type VerificationLanguage = typeof en;
type VerificationTranslator = TranslatorType<VerificationLanguage> & { base: BaseLang };

type VerificationVirtualColumns = {
 panelDesign: string | null;
 profileNick: string | null;
 profileAvatar: string | null;
 profileBanner: string | null;
 profileBio: string | null;
};

type VerificationRow = VerificationSetting & VerificationVirtualColumns;

export enum VerificationGroups {
 General = 'general',
 Roles = 'roles',
 Kick = 'kick',
 Bot = 'bot',
 Presence = 'presence',
 Profile = 'profile',
}

const verificationPlaceholders = withServerPlaceholders(...countPlaceholders);

export const panelDesignColumns: SavedDesignColumns = {
 embed: 'panelEmbed',
 components: 'panelComponents',
};

export default class VerificationPlugin extends Plugin<Events, VerificationLanguage> {
 name = 'Verification';
 settingName = PluginName.Verification;
 dependencies = [PluginName.Settings, PluginName.EmbedBuilder, PluginName.ComponentBuilder];
 tableName = 'VerificationSetting';
 placeholders = verificationPlaceholders;

 buttonActions: ButtonAction[] = [
  {
   route: VerificationRoute.Verify,
   label: async (guildId: string) => (await this.t(guildId)).verify(),
  },
 ];

 customBotPerms =
  PermissionFlagsBits.ViewChannel |
  PermissionFlagsBits.SendMessages |
  PermissionFlagsBits.ManageRoles |
  PermissionFlagsBits.KickMembers;

 /* eslint-disable @typescript-eslint/naming-convention */
 languageFiles = {
  'en-GB': en,
 };

 eventHandlers = {
  GUILD_MEMBER_ADD: (data) => {
   if (!this.isLiveFor(data.guild_id ?? '')) return;
   if (!this.isEnabled()) return;

   guildMemberAdd.call(this, data);
  },
  INTERACTION_CREATE: (data) => {
   if (!this.isLiveFor(data.guild_id ?? '')) return;
   if (!this.isEnabled()) return;

   interactionCreate.call(this, data);
  },
 } as Plugin<Events, VerificationLanguage>['eventHandlers'];
 /* eslint-enable @typescript-eslint/naming-convention */

 kicks = new VerificationKicks(this);
 bypass = new BypassCommand(this);

 getGuildCommands = (guildId: string, botId: string) => this.bypass.guildCommands(guildId, botId);

 onReady = async () => {
  await this.bypass.reconcile();
 };

 invalidateToken = async (cipher: string): Promise<void> => {
  const rows = await this.client.db.client.verificationSetting.findMany({
   where: { botToken: cipher },
   select: { guild: true },
  });
  await this.client.db.client.verificationSetting.updateMany({
   where: { botToken: cipher },
   data: { botToken: null },
  });
  await Promise.all(rows.map((row) => this.bypass.sync(row.guild)));
 };

 getEmojiSyncTokens = async (): Promise<string[]> =>
  (await this.customBotRows()).flatMap((row) => {
   try {
    return [decrypt(row.botToken ?? '')];
   } catch {
    return [];
   }
  });

 getCustomBotTargets = async (): Promise<Array<{ token: string; guildId: string }>> =>
  (await this.customBotRows()).flatMap((row) => {
   try {
    return [{ token: decrypt(row.botToken ?? ''), guildId: row.guild }];
   } catch {
    return [];
   }
  });

 private customBotRows = () =>
  this.client.db.client.verificationSetting.findMany({
   where: { botToken: { not: null } },
   select: { guild: true, botToken: true },
  });

 constructor(client: Client) {
  super(client);

  this.pluginBotKey = PluginBotKey.Verification;
  assertSchemaValid(this.settingsSchema);

  this.client.cache.on('scheduleExpired', (key: unknown) =>
   this.kicks.onScheduleExpired(String(key)),
  );
 }

 start = () => {
  this.kicks.reconcile().catch((e: Error) => this.nonFatalError(e, 'reconcileSchedules'));
  import('captcha-canvas').catch((e: Error) => this.nonFatalError(e, 'captchaPreload'));
 };

 onGuildRemoved = async (guildId: string) => {
  await this.client.db.client.verificationSetting.deleteMany({ where: { guild: guildId } });
 };

 checkPostPanel = async (guildId: string, userId: string): Promise<ActionCard> =>
  (await this.preparePanelPost(guildId, userId)).card;

 runPostPanel = async (guildId: string, userId: string): Promise<ActionResult> => {
  const { t, verification } = await this.preparePanelPost(guildId, userId);
  const { outcome } = await verification.publishPanel();
  if (outcome !== PanelOutcome.Posted) {
   throw new BridgeError(502, 'Could not post', undefined, t.errors.panelFailed());
  }

  return { result: { posted: true }, summary: t.panelPosted() };
 };

 private preparePanelPost = async (guildId: string, userId: string) => {
  await assertDashboardAccess.call(this, guildId, userId);

  const t = await this.t(guildId);
  const verification = await Verification.fetch(this, guildId, false);
  const channel = verification?.settings.channel;
  if (!verification || !channel) {
   throw new BridgeError(409, 'No channel', undefined, t.errors.noChannel());
  }
  await resolveChannel.call(this, guildId, channel);

  const card: ActionCard = {
   title: t.dashboard.postPanelTitle(),
   rows: [{ label: t.base.t.Channel(), value: channel }],
   consequences: [t.dashboard.postsNewPanel()],
   channels: [channel],
  };

  return { t, verification, card };
 };

 getCommands = () => ({
  commands: [],
  settings: [
   {
    category: SettingsCategory.Automation,
    commands: [
     new SlashCommandSubcommandBuilder()
      .setName(PluginName.Verification)
      .setDescription('Configure verification'),
    ],
   },
  ],
 });

 settingsSchema: SettingsSchemaDef = {
  table: 'verificationSetting',
  rowKey: 'id',
  multiRow: false,
  title: (t: VerificationTranslator) => t.settings.configTitle(),
  overviewDescription: (t: VerificationTranslator) => t.settings.overviewDescription(),
  rowLabel: (t: VerificationTranslator) => t.settings.configTitle(),
  onChange: async (ctx) => {
   await (ctx.plugin as VerificationPlugin).bypass.sync(ctx.guildId);
  },
  groups: [
   {
    id: VerificationGroups.General,
    label: (t: VerificationTranslator) => t.settings.groups.general(),
    emote: EmoteName.Shield,
    fields: [
     {
      column: 'active',
      editor: EditorType.Boolean,
      headerToggle: true,
      label: (t: VerificationTranslator) => t.settings.fields.active(),
      description: (t: VerificationTranslator) => t.settings.descriptions.active(),
     },
     {
      column: 'channel',
      editor: EditorType.Channel,
      channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
      required: true,
      label: (t: VerificationTranslator) => t.settings.fields.channel(),
      description: (t: VerificationTranslator) => t.settings.descriptions.channel(),
     },
     {
      column: 'logChannel',
      editor: EditorType.Channel,
      channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
      label: (t: VerificationTranslator) => t.settings.fields.logChannel(),
      description: (t: VerificationTranslator) => t.settings.descriptions.logChannel(),
     },
     {
      column: 'panelDesign',
      editor: EditorType.SavedDesign,
      emote: EmoteName.Message,
      label: (t: VerificationTranslator) => t.settings.fields.panelDesign(),
      description: (t: VerificationTranslator) =>
       t.settings.descriptions.panelDesign({
        list: renderPlaceholderList(verificationPlaceholders),
       }),
      arity: FieldArity.Single,
      ...savedDesignField('verificationSetting', panelDesignColumns, 2),
     },
    ],
    actions: [
     {
      customId: VerificationRoute.PostPanel,
      label: (t: VerificationTranslator) => t.settings.postPanel(),
      description: (t: VerificationTranslator) => t.settings.postPanelDescription(),
      buttonLabel: (t: VerificationTranslator) => t.base.t.Post(),
      emote: EmoteName.Message,
     },
    ],
   },
   {
    id: VerificationGroups.Roles,
    label: (t: VerificationTranslator) => t.settings.groups.roles(),
    emote: EmoteName.Role,
    fields: [
     {
      column: 'verifiedRole',
      editor: EditorType.Role,
      required: true,
      label: (t: VerificationTranslator) => t.settings.fields.verifiedRole(),
      description: (t: VerificationTranslator) => t.settings.descriptions.verifiedRole(),
     },
     {
      column: 'pendingRole',
      editor: EditorType.Role,
      label: (t: VerificationTranslator) => t.settings.fields.pendingRole(),
      description: (t: VerificationTranslator) => t.settings.descriptions.pendingRole(),
     },
    ],
   },
   {
    id: VerificationGroups.Kick,
    label: (t: VerificationTranslator) => t.settings.groups.kick(),
    emote: EmoteName.Kick,
    fields: [
     {
      column: 'kick',
      editor: EditorType.Boolean,
      label: (t: VerificationTranslator) => t.settings.fields.kick(),
      description: (t: VerificationTranslator) => t.settings.descriptions.kick(),
     },
     {
      column: 'kickAfter',
      editor: EditorType.Duration,
      label: (t: VerificationTranslator) => t.settings.fields.kickAfter(),
      description: (t: VerificationTranslator) => t.settings.descriptions.kickAfter(),
      showIf: (row) => ({ ok: row.kick, reason: en.settings.reasons.kickOnly }),
     },
    ],
   },
   {
    id: VerificationGroups.Bot,
    label: (t: VerificationTranslator) => t.settings.groups.bot(),
    emote: EmoteName.Bot,
    fields: [
     {
      column: 'botToken',
      editor: EditorType.BotToken,
      emote: EmoteName.Lock,
      arity: FieldArity.Single,
      secret: true,
      transform: verificationBotTokenTransform,
      label: (t: VerificationTranslator) => t.settings.fields.botToken(),
      description: (t: VerificationTranslator) => t.settings.descriptions.botToken(),
     },
    ],
   },
   {
    id: VerificationGroups.Presence,
    label: (t: VerificationTranslator) => t.settings.groups.presence(),
    emote: EmoteName.Activity,
    fields: [
     {
      column: 'presenceType',
      editor: EditorType.PresenceActivityType,
      emote: EmoteName.Activity,
      arity: FieldArity.Single,
      showIf: customBotOnly(en.settings.reasons.customBotOnly),
      label: (t: VerificationTranslator) => t.settings.fields.presenceType(),
      description: (t: VerificationTranslator) => t.settings.descriptions.presenceType(),
      options: Object.values(PresenceActivityType).map((value) => ({
       value,
       label: (t: VerificationTranslator) => t.settings.presenceTypes[value](),
      })),
     },
     {
      column: 'presenceText',
      editor: EditorType.String,
      emote: EmoteName.Message,
      showIf: customBotOnly(en.settings.reasons.customBotOnly),
      label: (t: VerificationTranslator) => t.settings.fields.presenceText(),
      description: (t: VerificationTranslator) => t.settings.descriptions.presenceText(),
     },
     {
      column: 'presenceEmoji',
      editor: EditorType.String,
      emote: EmoteName.Emoji,
      transform: verificationPresenceEmojiTransform,
      showIf: customBotOnly(en.settings.reasons.customBotOnly),
      label: (t: VerificationTranslator) => t.settings.fields.presenceEmoji(),
      description: (t: VerificationTranslator) => t.settings.descriptions.presenceEmoji(),
     },
    ],
   },
   {
    id: VerificationGroups.Profile,
    label: (t: VerificationTranslator) => t.settings.groups.profile(),
    emote: EmoteName.Image,
    fields: [
     {
      column: 'profileNick',
      editor: EditorType.String,
      emote: EmoteName.Author,
      arity: FieldArity.Single,
      virtual: verificationProfileVirtual(BotProfilePart.Nick),
      label: (t: VerificationTranslator) => t.settings.fields.profileNick(),
      description: (t: VerificationTranslator) => t.settings.descriptions.profileNick(),
     },
     {
      column: 'profileAvatar',
      editor: EditorType.String,
      emote: EmoteName.Avatar,
      arity: FieldArity.Single,
      transform: verificationProfileImageTransform,
      virtual: verificationProfileVirtual(BotProfilePart.Avatar),
      label: (t: VerificationTranslator) => t.settings.fields.profileAvatar(),
      description: (t: VerificationTranslator) => t.settings.descriptions.profileAvatar(),
     },
     {
      column: 'profileBanner',
      editor: EditorType.String,
      emote: EmoteName.Banner,
      arity: FieldArity.Single,
      transform: verificationProfileImageTransform,
      virtual: verificationProfileVirtual(BotProfilePart.Banner),
      label: (t: VerificationTranslator) => t.settings.fields.profileBanner(),
      description: (t: VerificationTranslator) => t.settings.descriptions.profileBanner(),
     },
     {
      column: 'profileBio',
      editor: EditorType.String,
      emote: EmoteName.Paragraph,
      arity: FieldArity.Single,
      multiline: true,
      virtual: verificationProfileVirtual(BotProfilePart.Bio),
      label: (t: VerificationTranslator) => t.settings.fields.profileBio(),
      description: (t: VerificationTranslator) => t.settings.descriptions.profileBio(),
     },
    ],
   },
  ],
  guide: {
   title: (t: VerificationTranslator) => t.guide.title(),
   intro: (t: VerificationTranslator) => t.guide.intro(),
   advert: {
    text: (t: VerificationTranslator) => t.guide.advertText(),
    buttonLabel: (t: VerificationTranslator) => t.guide.advertButton(),
    emote: EmoteName.Shield,
   },
   sections: [
    {
     id: VerificationGroups.General,
     label: (t: VerificationTranslator) => t.settings.groups.general(),
     emote: EmoteName.Shield,
     steps: [
      {
       column: 'channel',
       label: (t: VerificationTranslator) => t.settings.fields.channel(),
       required: true,
      },
      {
       column: 'verifiedRole',
       label: (t: VerificationTranslator) => t.settings.fields.verifiedRole(),
       required: true,
      },
      {
       action: {
        customId: VerificationRoute.PostPanel,
        doneIf: (row) => Boolean(row.panelMessage),
       },
       label: (t: VerificationTranslator) => t.settings.postPanel(),
       description: (t: VerificationTranslator) => t.settings.postPanelDescription(),
      },
      {
       column: 'active',
       label: (t: VerificationTranslator) => t.guide.enable(),
       required: true,
      },
      {
       column: 'pendingRole',
       label: (t: VerificationTranslator) => t.settings.fields.pendingRole(),
      },
     ],
    },
   ],
  },
 } satisfies SettingsSchemaDef<VerificationRow, VerificationTranslator>;
}

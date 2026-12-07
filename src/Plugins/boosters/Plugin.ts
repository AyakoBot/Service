import { TierBasis } from '@ayako/database';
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
 idSelector,
 PluginName,
 SettingsCategory,
 type BaseLang,
} from '../../Classes/abstracts/Plugin.js';
import type Client from '../../Classes/Client.js';
import { assertDashboardAccess } from '../../Util/dashboardAccess.js';
import { PluginBotKey } from '../../Util/pluginBotKey.js';
import type { TranslatorType } from '../../Util/translator.js';
import { assertSchemaValid } from '../settings/SettingsSchema.js';
import { BridgeError } from '../settings/Util/bridgeGuard.js';

import BoostAnnouncer from './Classes/BoostAnnouncer.js';
import BoosterRoles from './Classes/BoosterRoles.js';
import {
 BoostersCommand,
 BoostersOption,
 BoostersSettingName,
 BoostersSubcommand,
} from './Classes/Commands.js';
import BoostLedger from './Classes/BoostLedger.js';
import BoostLogger from './Classes/BoostLogger.js';
import settingsSchema from './Classes/settingsSchema.js';
import tiersSchema from './Classes/tiersSchema.js';
import guildCreate from './Events/GuildCreate/index.js';
import guildMemberAdd from './Events/GuildMemberAdd/index.js';
import guildMemberRemove from './Events/GuildMemberRemove/index.js';
import guildMemberUpdate from './Events/GuildMemberUpdate/index.js';
import guildUpdate from './Events/GuildUpdate/index.js';
import interactionCreate from './Events/InteractionCreate/index.js';
import en from './Language/en-GB.json' with { type: 'json' };
import { boardOf, type BoardPosition } from './Util/board.js';
import type { BoardEntry } from './Util/boostDays.js';

type Events =
 | GatewayDispatchEvents.GuildMemberAdd
 | GatewayDispatchEvents.GuildMemberUpdate
 | GatewayDispatchEvents.GuildMemberRemove
 | GatewayDispatchEvents.GuildCreate
 | GatewayDispatchEvents.GuildUpdate
 | GatewayDispatchEvents.InteractionCreate;

type BoostersLanguage = typeof en;
export type BoostersTranslator = TranslatorType<BoostersLanguage> & { base: BaseLang };

export default class BoostersPlugin extends Plugin<Events, BoostersLanguage> {
 name = 'Boosters';
 settingName = PluginName.Boosters;
 tableName = 'boosterRoleSettings';

 dependencies = [PluginName.Settings, PluginName.EmbedBuilder, PluginName.ComponentBuilder];

 customBotPerms =
  PermissionFlagsBits.ManageRoles |
  PermissionFlagsBits.ViewChannel |
  PermissionFlagsBits.SendMessages |
  PermissionFlagsBits.EmbedLinks;

 boosters: BoosterRoles;
 ledger: BoostLedger;
 logs: BoostLogger;
 announcer: BoostAnnouncer;

 settingsSchema = settingsSchema;

 extraSchemas = { [BoostersSettingName.Tiers]: tiersSchema };

 pilotGuilds = ['1518697272525979648', '1347939330684882944', '298954459172700181'];

 /* eslint-disable @typescript-eslint/naming-convention */
 languageFiles = {
  'en-GB': en,
 };

 eventHandlers = {
  GUILD_MEMBER_ADD: (data) => {
   if (!this.pilotGuilds.includes(data.guild_id || '')) return; // TODO: remove
   if (!this.isEnabled()) return;

   guildMemberAdd.call(this, data);
  },
  GUILD_MEMBER_UPDATE: (data) => {
   if (!this.pilotGuilds.includes(data.guild_id || '')) return; // TODO: remove
   if (!this.isEnabled()) return;

   guildMemberUpdate.call(this, data);
  },
  GUILD_MEMBER_REMOVE: (data) => {
   if (!this.pilotGuilds.includes(data.guild_id || '')) return; // TODO: remove
   if (!this.isEnabled()) return;

   guildMemberRemove.call(this, data);
  },
  GUILD_CREATE: (data) => {
   if (!this.pilotGuilds.includes(data.id || '')) return; // TODO: remove
   if (!this.isEnabled()) return;

   guildCreate.call(this, data);
  },
  GUILD_UPDATE: (data) => {
   if (!this.pilotGuilds.includes(data.id || '')) return; // TODO: remove
   if (!this.isEnabled()) return;

   guildUpdate.call(this, data);
  },
  INTERACTION_CREATE: (data) => {
   if (!this.pilotGuilds.includes(data.guild_id || '')) return; // TODO: remove
   if (!this.isEnabled()) return;

   interactionCreate.call(this, data);
  },
 } as Plugin<Events, BoostersLanguage>['eventHandlers'];
 /* eslint-enable @typescript-eslint/naming-convention */

 constructor(client: Client) {
  super(client);
  this.pluginBotKey = PluginBotKey.Boosters;
  assertSchemaValid(this.settingsSchema);
  assertSchemaValid(tiersSchema);

  this.ledger = new BoostLedger(this);
  this.boosters = new BoosterRoles(this);
  this.logs = new BoostLogger(this);
  this.announcer = new BoostAnnouncer(this);

  this.client.cache.on('scheduleExpired', (key: unknown) =>
   this.boosters.onScheduleExpired(String(key)),
  );
 }

 start = () => {
  this.boosters
   .reconcile()
   .catch((error: Error) => this.nonFatalError(error, 'boosters.reconcile'));

  this.ledger
   .reconcile()
   .catch((error: Error) => this.nonFatalError(error, 'boosters.ledger.reconcile'));
 };

 onGuildRemoved = async (guildId: string) => {
  await Promise.all([this.boosters.purgeGuild(guildId), this.ledger.purgeGuild(guildId)]);

  await this.client.db.client.boostMilestone.deleteMany({ where: { guild: guildId } });
  await this.client.db.client.boosterRoleSettings.deleteMany({ where: { guild: guildId } });
 };

 boostLeaderboard = async (
  guildId: string,
  userId: string,
  basis: TierBasis,
 ): Promise<{ basis: TierBasis; top: BoardEntry[]; own: BoardPosition | null }> => {
  if (!Object.values(TierBasis).includes(basis)) throw new BridgeError(400, 'Invalid request');
  await assertDashboardAccess.call(this, guildId, userId);

  return { basis, ...(await boardOf.call(this, guildId, basis, userId)) };
 };

 getCommands = () => ({
  commands: [
   new SlashCommandBuilder()
    .setName(BoostersCommand.Boosts)
    .setDescription('See who boosts this Server')
    .setContexts([InteractionContextType.Guild])
    .setIntegrationTypes([ApplicationIntegrationType.GuildInstall])
    .addSubcommand(
     new SlashCommandSubcommandBuilder()
      .setName(BoostersSubcommand.Leaderboard)
      .setDescription('The Members who boosted this Server the longest'),
    )
    .addSubcommand(
     new SlashCommandSubcommandBuilder()
      .setName(BoostersSubcommand.Rank)
      .setDescription('How long a Member has boosted this Server')
      .addUserOption(
       new SlashCommandUserOption()
        .setName(BoostersOption.User)
        .setDescription('The Member to look up')
        .setRequired(false),
      ),
    ),
  ],
  settings: [
   {
    category: SettingsCategory.Nitro,
    commands: [
     new SlashCommandSubcommandBuilder()
      .setName(PluginName.Boosters)
      .setDescription('Configure Boost monitoring, announcements and Booster-Roles')
      .addStringOption(idSelector),
    ],
   },
  ],
 });
}

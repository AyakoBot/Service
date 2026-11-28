import { RequestHandlerError, type API } from '@ayako/api';
import { SlashCommandBuilder, SlashCommandUserOption } from '@discordjs/builders';
import {
 ApplicationIntegrationType,
 InteractionContextType,
 PermissionFlagsBits,
 type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord-api-types/v10';

import type Client from '../../../Classes/Client.js';
import type VerificationPlugin from '../Plugin.js';

import { origin, VerificationCommand, VerificationOption } from './Routes.js';

type CommandBody = RESTPostAPIChatInputApplicationCommandsJSONBody;

export enum CheckOutcome {
 Installed = 'installed',
 Present = 'present',
 Skipped = 'skipped',
 Failed = 'failed',
}

export default class BypassCommand {
 plugin: VerificationPlugin;
 client: Client;

 constructor(plugin: VerificationPlugin) {
  this.plugin = plugin;
  this.client = plugin.client;
 }

 body = (): CommandBody =>
  new SlashCommandBuilder()
   .setName(VerificationCommand.Bypass)
   .setDescription('Verify a member without the captcha')
   .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
   .setContexts([InteractionContextType.Guild])
   .setIntegrationTypes([ApplicationIntegrationType.GuildInstall])
   .addUserOption(
    new SlashCommandUserOption()
     .setName(VerificationOption.User)
     .setDescription('The member to verify')
     .setRequired(true),
   )
   .toJSON();

 guildCommands = async (guildId: string, botId: string): Promise<CommandBody[]> => {
  const row = await this.row(guildId);
  if (!row?.active) return [];

  const serving = await this.plugin.getAPI(guildId, row.botToken);
  return serving.botId === botId ? [this.body()] : [];
 };

 sync = async (guildId: string): Promise<void> => {
  const row = await this.row(guildId);
  const serving = await this.plugin.getAPI(guildId, row?.botToken);

  if (!row?.active) {
   await this.remove(serving, guildId, true);
  } else if (!(await this.cachedCommands(serving, guildId)).length) {
   const failed = await this.install(serving, guildId);
   if (failed) this.plugin.nonFatalError(failed, 'bypass install');
  }

  await this.removeElsewhere(serving, guildId);
 };

 reconcile = async (): Promise<Record<CheckOutcome, number>> => {
  const rows = await this.client.db.client.verificationSetting.findMany({
   where: { active: true },
  });
  const tally: Record<CheckOutcome, number> = {
   [CheckOutcome.Installed]: 0,
   [CheckOutcome.Present]: 0,
   [CheckOutcome.Skipped]: 0,
   [CheckOutcome.Failed]: 0,
  };
  const reasons = new Map<string, number>();

  for (const row of rows) {
   const outcome = await this.ensure(row.guild, row.botToken);
   if (outcome instanceof RequestHandlerError) {
    tally[CheckOutcome.Failed] += 1;
    const reason = outcome.errorMessage ?? 'unknown';
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
   } else {
    tally[outcome] += 1;
   }
  }

  this.plugin.logger.log(
   `[Verification] /bypass boot check: ${Object.entries(tally)
    .map(([outcome, count]) => `${outcome} ${count}`)
    .join(', ')}${[...reasons].map(([reason, count]) => `; ${reason}: ${count}`).join('')}`,
  );

  return tally;
 };

 private ensure = async (
  guildId: string,
  botToken: string | null,
 ): Promise<CheckOutcome | RequestHandlerError<never>> => {
  if (!(await this.client.cache.guilds.get(guildId))) return CheckOutcome.Skipped;

  const api = await this.plugin.getAPI(guildId, botToken);
  await this.removeElsewhere(api, guildId);
  if (!this.ownApis(guildId).some((own) => own.botId === api.botId)) return CheckOutcome.Skipped;
  if ((await this.cachedCommands(api, guildId)).length) return CheckOutcome.Present;

  return (await this.install(api, guildId)) ?? CheckOutcome.Installed;
 };

 private install = async (api: API, guildId: string) => {
  const created = await api.applicationCommands.createGuildCommand(guildId, this.body(), {
   origin,
   reason: 'Verification is on, so /bypass is available',
  });
  if (created instanceof RequestHandlerError) return created as RequestHandlerError<never>;

  await this.client.cache.guildCommands.set({ ...created, guild_id: guildId });
  return null;
 };

 private remove = async (api: API, guildId: string, fetchWhenUncached: boolean) => {
  const cached = await this.cachedCommands(api, guildId);
  const found =
   cached.length || !fetchWhenUncached ? cached : await this.fetchedCommands(api, guildId);

  await Promise.all(
   found.map(async (command) => {
    const res = await api.applicationCommands.deleteGuildCommand(guildId, command.id, {
     origin,
     reason: 'Verification is off, so /bypass is removed',
    });
    if (res instanceof RequestHandlerError) {
     this.plugin.nonFatalError(res, 'bypass remove');
     return;
    }
    await this.client.cache.guildCommands.del(command.id);
   }),
  );
 };

 private removeElsewhere = async (serving: API, guildId: string) => {
  await Promise.all(
   this.ownApis(guildId)
    .filter((api) => api.botId !== serving.botId)
    .map((api) => this.remove(api, guildId, false)),
  );
 };

 private cachedCommands = async (api: API, guildId: string) =>
  (await this.client.cache.guildCommands.getAll(guildId, api.botId)).filter(
   (command) => command.name === VerificationCommand.Bypass,
  );

 private fetchedCommands = async (api: API, guildId: string) => {
  const commands = await api.applicationCommands.getGuildCommands(guildId, undefined, {
   origin,
   reason: 'Looking up /bypass before removing it',
  });
  if (commands instanceof RequestHandlerError) return [];

  return commands.filter((command) => command.name === VerificationCommand.Bypass);
 };

 private ownApis = (guildId: string): API[] => {
  const apis = [this.client.getBaseAPI(guildId), this.plugin.getPluginAPI(guildId)];
  return apis.filter((api, index) => apis.findIndex((other) => other.botId === api.botId) === index);
 };

 private row = (guildId: string) =>
  this.client.db.client.verificationSetting.findFirst({ where: { guild: guildId } });
}

import { RequestHandlerError, type API } from '@ayako/api';
import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import {
 ButtonStyle,
 MessageFlags,
 OAuth2Scopes,
 type APIApplicationCommandPermission,
 type APIChatInputApplicationCommandInteraction,
 type APIMessageComponentInteraction,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import type Client from '../../../Classes/Client.js';
import ephemeralNote from '../../../Util/ephemeralNote.js';
import { hasManageGuild } from '../../settings/Util/authorizeSettings.js';
import { buttonEmoji } from '../../settings/Util/settingsEmotes.js';
import { interactions } from '../Constants/interactions.js';
import type RPPlugin from '../Plugin.js';
import resolveGuildCommandPermissions from '../Util/resolveGuildCommandPermissions.js';

import { InstallOutcome } from './CommandInstaller.js';
import DBRPManager, { RPManagerErrors } from './DBRPManager.js';
import { commandName, RPRoute } from './Routes.js';

type Translator = Awaited<ReturnType<RPPlugin['t']>>;
type GuildCommand = Awaited<ReturnType<Client['cache']['guildCommands']['getAll']>>[number];

const hourMs = 3_600_000;
const origin = 'RP permission sync';

export default class RPManager extends DBRPManager {
 async show(cmd: APIChatInputApplicationCommandInteraction) {
  this.assertManageGuild(cmd);

  const t = await this.t();
  await (await this.buildView(t, cmd)).reply(cmd);
 }

 async toggle(cmd: APIMessageComponentInteraction) {
  this.assertManageGuild(cmd);

  const t = await this.t();
  const active = (await this.get())?.active ?? false;

  if (active) { await this.plugin.installer.uninstall(this.guild); } else {
   const outcome = await this.plugin.installer.install(this.guild);
   if (outcome === InstallOutcome.CapReached) {
    ephemeralNote.call(this.plugin, cmd, t.manager.dailyCap());
    return null;
   }
   if (outcome === InstallOutcome.Failed || outcome === InstallOutcome.AlreadyRunning) {
    ephemeralNote.call(this.plugin, cmd, t.manager.installFailed());
    return null;
   }
  }

  const updated = await super.toggle(cmd, !active);
  await (await this.buildView(t, cmd)).update(cmd);
  return updated;
 }

 async sync(cmd: APIMessageComponentInteraction) {
  this.assertManageGuild(cmd);

  const t = await this.t();
  const row = await this.get();
  if (Number(row?.lastSyncRun ?? 0) > Date.now() - hourMs) {
   ephemeralNote.call(this.plugin, cmd, t.manager.syncCooldown());
   return null;
  }

  const userId = cmd.member?.user.id ?? cmd.user?.id ?? '';
  const api = await this.plugin.getAPI(this.guild);
  const accessToken = await this.resolveAccessToken(api, userId);

  const guildCommands = await this.client.cache.guildCommands.getAll(this.guild, api.botId);
  const permissions = await this.rpPermissions(guildCommands, api.botId);
  if (!permissions) {
   ephemeralNote.call(this.plugin, cmd, t.base.errors.commandNotFound());
   return null;
  }

  const updated = await super.sync(cmd);
  await (await this.buildView(t, cmd)).update(cmd);
  await this.applyPermissions(api, accessToken, guildCommands, permissions);

  await this.client.getBaseAPI().webhooks.execute(
   cmd.application_id,
   cmd.token,
   {
    content: t.manager.willTake({ time: `<t:${Math.floor((Date.now() + hourMs) / 1000)}:R>` }),
    flags: MessageFlags.Ephemeral,
   },
   { origin, reason: 'RP permission sync confirmation' },
  );

  return updated;
 }

 private t() {
  return this.plugin.t(this.guild);
 }

 private assertManageGuild(
  cmd: APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction,
 ) {
  if (!hasManageGuild(cmd.member?.permissions)) {
   throw new Error(RPManagerErrors.manageGuildRequired);
  }
 }

 private async resolveAccessToken(api: API, userId: string): Promise<string> {
  const token = await this.getToken(userId, api.botId);
  if (!token) throw new Error(RPManagerErrors.notLoggedIn);
  if (!token.scopes.includes(OAuth2Scopes.ApplicationCommandsPermissionsUpdate)) {
   throw new Error(RPManagerErrors.badScopes);
  }

  if (Number(token.expires ?? 0) >= Date.now()) {
   if (!token.accessToken) throw new Error(RPManagerErrors.notLoggedIn);
   return token.accessToken;
  }

  const refreshed = await api.oauth2.refreshToken(
   {
    client_id: api.botId,
    client_secret: await this.appSecret(api.botId),
    grant_type: 'refresh_token',
    refresh_token: token.refreshToken ?? '',
   },
   { origin, reason: 'Refreshing OAuth token for RP permission sync' },
  );
  if (refreshed instanceof RequestHandlerError) throw new Error(RPManagerErrors.notLoggedIn);

  await this.updateToken(userId, api.botId, {
   accessToken: refreshed.access_token,
   expires: Date.now() + refreshed.expires_in * 1000,
   ...(refreshed.refresh_token ? { refreshToken: refreshed.refresh_token } : {}),
  });

  return refreshed.access_token;
 }

 private async rpPermissions(
  guildCommands: GuildCommand[],
  appId: string,
 ): Promise<APIApplicationCommandPermission[] | null> {
  const rpCommand =
   guildCommands.find((command) => command.name === commandName) ??
   (await this.client.cache.commands.getAll(appId)).find(
    (command) => command.name === commandName,
   );
  if (!rpCommand) return null;

  const guildPerms = await resolveGuildCommandPermissions.call(this.plugin, this.guild);
  return (guildPerms ?? [])
   .filter((perm) => perm.command_id === rpCommand.id)
   .map((perm) => ({ id: perm.id, type: perm.type, permission: perm.permission }));
 }

 private async applyPermissions(
  api: API,
  accessToken: string,
  guildCommands: GuildCommand[],
  permissions: APIApplicationCommandPermission[],
 ) {
  const rpNames = new Set(interactions.map((command) => command.name));
  const results = await Promise.all(
   guildCommands
    .filter((command) => rpNames.has(command.name))
    .map((command) =>
     api.applicationCommands.editGuildCommandPermissions(
      accessToken,
      this.guild,
      command.id,
      { permissions },
      { origin, reason: 'Applying /rp overwrites to RP action command' },
     ),
    ),
  );
  results.forEach((res) => {
   if (!(res instanceof RequestHandlerError)) return;
   this.plugin.nonFatalError(res, 'RP permission sync edit');
  });
 }

 private async buildView(
  t: Translator,
  cmd: APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction,
 ): Promise<MessagePayload> {
  const api = await this.plugin.getAPI(this.guild);
  const emotes = this.client.emojis.for(await this.plugin.getInteractionAPI(cmd));
  const row = await this.get();

  const active = row?.active ?? false;
  const canEnable = row ? this.plugin.installer.canEnable(row) : true;
  const sameDay = Number(row?.enableRunsDay ?? 0) === new Date().setHours(0, 0, 0, 0);
  const runsToday = sameDay ? (row?.enableRuns ?? 0) : 0;
  const lastSyncRun = Number(row?.lastSyncRun ?? 0);
  const lastSyncDisplay = lastSyncRun
   ? `<t:${Math.floor(lastSyncRun / 1000)}:R>`
   : t.base.t.Never();

  const appId = api.botId;
  const isCustom = appId !== this.client.getBaseAPI().botId;
  const authorizeUrl =
   `https://discord.com/oauth2/authorize?client_id=${appId}` +
   '&response_type=code&redirect_uri=https%3A%2F%2Fayakobot.com%2Flogin' +
   `&scope=${OAuth2Scopes.ApplicationCommandsPermissionsUpdate}+${OAuth2Scopes.Identify}${
   isCustom ? `&state=${this.guild}` : ''}`;

  const container = new ContainerBuilder()
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
     [
      `### ${t.manager.author()}`,
      t.manager.desc(),
      '',
      t.manager.runsToday({ count: runsToday }),
      `${t.manager.lastSync()}: ${lastSyncDisplay}`,
     ].join('\n'),
    ),
   )
   .addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
     new ButtonBuilder()
      .setStyle(active ? ButtonStyle.Success : ButtonStyle.Danger)
      .setLabel(t.manager.toggle())
      .setEmoji(buttonEmoji(active ? emotes.enabled : emotes.disabled))
      .setDisabled(!canEnable && !active)
      .setCustomId(this.plugin.getRoute(RPRoute.Toggle)),
     new ButtonBuilder()
      .setStyle(ButtonStyle.Secondary)
      .setLabel(t.manager.sync())
      .setEmoji(buttonEmoji(emotes.refresh))
      .setDisabled(!active || lastSyncRun > Date.now() - hourMs)
      .setCustomId(this.plugin.getRoute(RPRoute.Sync)),
     new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel(t.manager.login())
      .setURL(authorizeUrl),
    ),
   );

  return new MessagePayload(this.client, { origin: this.plugin.name, reason: 'RP manager view' })
   .setFlags(MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral)
   .setComponents([container.toJSON()]);
 }
}

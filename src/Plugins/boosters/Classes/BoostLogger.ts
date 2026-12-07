import { RequestHandlerError } from '@ayako/api';
import type { BoosterRoleSettings } from '@ayako/database';
import { RoleMode } from '@ayako/database';
import type { RUser } from '@ayako/utility';
import { EmbedBuilder } from '@discordjs/builders';
import type { APIEmbed, APIUser } from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import type Client from '../../../Classes/Client.js';
import constants from '../../../Classes/Constants.js';
import { Colors } from '../../../Types/index.js';
import getUser from '../../../Util/getUser.js';
import { logMergeTimeoutMs, origin } from '../constants.js';
import type BoostersPlugin from '../Plugin.js';
import type { TierPlan } from '../Util/boostDays.js';

type Translator = Awaited<ReturnType<BoostersPlugin['t']>>;

export default class BoostLogger {
 plugin: BoostersPlugin;
 client: Client;

 constructor(plugin: BoostersPlugin) {
  this.plugin = plugin;
  this.client = plugin.client;
 }

 boostStarted = async (settings: BoosterRoleSettings, userId: string): Promise<void> => {
  const t = await this.plugin.t(settings.guild);

  await this.log(
   settings,
   new EmbedBuilder()
    .setAuthor({ name: t.booster.started.author() })
    .setColor(Colors.Success)
    .setDescription(t.booster.started.description({ target: await this.userLine(userId, t) }))
    .setTimestamp(new Date())
    .toJSON(),
  );
 };

 boostEnded = async (settings: BoosterRoleSettings, userId: string): Promise<void> => {
  const t = await this.plugin.t(settings.guild);

  await this.log(
   settings,
   new EmbedBuilder()
    .setAuthor({ name: t.booster.stopped.author() })
    .setColor(Colors.Danger)
    .setDescription(t.booster.stopped.description({ target: await this.userLine(userId, t) }))
    .setTimestamp(new Date())
    .toJSON(),
  );
 };

 roleGrant = async (
  settings: BoosterRoleSettings,
  userId: string,
  plan: TierPlan,
  days: number,
 ): Promise<void> => {
  const t = await this.plugin.t(settings.guild);
  const copy =
   settings.roleMode === RoleMode.replace ? t.booster.replaceRoles : t.booster.stackRoles;

  const embed = new EmbedBuilder()
   .setAuthor({ name: copy.author() })
   .setColor(Colors.Info)
   .setDescription(
    copy.description({ target: await this.userLine(userId, t), days: String(days) }),
   )
   .setTimestamp(new Date());

  if (plan.add.length) {
   embed.addFields({
    name: t.base.t.Added(),
    value: plan.add.map((roleId) => `<@&${roleId}>`).join(', '),
    inline: false,
   });
  }

  if (plan.remove.length) {
   embed.addFields({
    name: t.base.t.Removed(),
    value: plan.remove.map((roleId) => `<@&${roleId}>`).join(', '),
    inline: false,
   });
  }

  await this.log(settings, embed.toJSON());
 };

 private log = async (settings: BoosterRoleSettings, embed: APIEmbed): Promise<void> => {
  if (!settings.logChannels.length) return;

  await new MessagePayload(this.client, { origin, reason: 'Booster log' })
   .setEmbeds([embed])
   .setAllowedMentionsRoles([])
   .setAllowedMentionsUsers([])
   .setMergeTimeout(logMergeTimeoutMs)
   .setSendTo([{ channel: settings.logChannels, guildId: settings.guild }])
   .send();
 };

 private resolveUser = async (userId: string): Promise<RUser | APIUser | null> => {
  const user = await getUser.call(this.client, userId);
  return !user || user instanceof RequestHandlerError ? null : user;
 };

 private userLine = async (userId: string, t: Translator): Promise<string> => {
  const user = await this.resolveUser(userId);
  if (!user) return `**${t.base.t.User()} <@${userId}> / \`${userId}\`**`;

  return `**${t.base.t.User()} <@${userId}> / \`${constants.formatters.user(user)}\` / \`${userId}\`**`;
 };
}

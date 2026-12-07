import { RequestHandlerError } from '@ayako/api';
import type { BoosterRole, BoosterRoleSettings } from '@ayako/database';
import type { RUser } from '@ayako/utility';
import { MessageFlags, type APIEmbed } from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import type Client from '../../../Classes/Client.js';
import interpolate from '../../../Util/interpolate.js';
import { memberCountVars } from '../../../Util/memberCounts.js';
import { memberVars, serverVars, type PlaceholderVars } from '../../../Util/placeholderVars.js';
import { designRefs, resolveSavedContent, type SavedDesignRefs } from '../../../Util/savedRef.js';
import { origin } from '../constants.js';
import type BoostersPlugin from '../Plugin.js';
import type { BoostersTranslator } from '../Plugin.js';
import {
 crossedRecently,
 monthCrossedRecently,
 monthKey,
 monthsOf,
 type BoostStats,
} from '../Util/boostDays.js';
import { tierSpan } from '../Util/thresholdText.js';

import {
 dmDesignColumns,
 levelDesignColumns,
 milestoneDesignColumns,
 notifDesignColumns,
 returnDesignColumns,
} from './settingsSchema.js';

export enum AnnounceKind {
 New = 'new',
 Returning = 'returning',
 Milestone = 'milestone',
 Monthly = 'monthly',
 Level = 'level',
 Thanks = 'thanks',
}

interface KindConfig {
 enabled: (row: BoosterRoleSettings) => boolean;
 refs: (row: BoosterRoleSettings) => SavedDesignRefs;
 fallback: (t: BoostersTranslator, vars: PlaceholderVars) => string;
}

const milestoneRefs = (row: BoosterRoleSettings): SavedDesignRefs =>
 designRefs(row, milestoneDesignColumns);

const kinds: Record<AnnounceKind, KindConfig> = {
 [AnnounceKind.New]: {
  enabled: (row) => row.notification,
  refs: (row) => designRefs(row, notifDesignColumns),
  fallback: (t, vars) => t.announce.new(vars),
 },
 [AnnounceKind.Returning]: {
  enabled: (row) => row.returning,
  refs: (row) => designRefs(row, returnDesignColumns),
  fallback: (t, vars) => t.announce.returning(vars),
 },
 [AnnounceKind.Milestone]: {
  enabled: (row) => row.milestones,
  refs: milestoneRefs,
  fallback: (t, vars) => t.announce.milestone(vars),
 },
 [AnnounceKind.Monthly]: {
  enabled: (row) => row.monthly,
  refs: milestoneRefs,
  fallback: (t, vars) =>
   Number(vars.streak) === 1 ? t.announce.monthly.one(vars) : t.announce.monthly.other(vars),
 },
 [AnnounceKind.Level]: {
  enabled: (row) => row.levelChanges,
  refs: (row) => designRefs(row, levelDesignColumns),
  fallback: (t, vars) => t.announce.level(vars),
 },
 [AnnounceKind.Thanks]: {
  enabled: (row) => row.thankDM,
  refs: (row) => designRefs(row, dmDesignColumns),
  fallback: (t, vars) => t.announce.thanks(vars),
 },
};

export default class BoostAnnouncer {
 plugin: BoostersPlugin;
 client: Client;

 constructor(plugin: BoostersPlugin) {
  this.plugin = plugin;
  this.client = plugin.client;
 }

 boostStarted = async (
  settings: BoosterRoleSettings,
  userId: string,
  returning: boolean,
  stats: BoostStats,
 ): Promise<void> => {
  const kind = returning && settings.returning ? AnnounceKind.Returning : AnnounceKind.New;
  await this.post(settings, kind, userId, stats);
 };

 thank = async (settings: BoosterRoleSettings, userId: string, stats: BoostStats) =>
  this.post(settings, AnnounceKind.Thanks, userId, stats);

 progress = async (
  settings: BoosterRoleSettings,
  userId: string,
  eligible: BoosterRole[],
  stats: BoostStats,
 ): Promise<void> => {
  const where = { guild: settings.guild, user: userId };
  const reached = eligible.filter((tier) => Number(tier.days) > 0);
  const key = stats.run ? monthKey(stats.run) : null;

  const announced = await this.client.db.client.boostMilestone.findUnique({
   where: { guild_user: where },
  });

  if (!announced) {
   await this.client.db.client.boostMilestone.createMany({
    data: [{ ...where, tiers: reached.map((tier) => tier.id), monthKey: key }],
    skipDuplicates: true,
   });
   return;
  }

  for (const tier of reached.filter((row) => !announced.tiers.includes(row.id))) {
   const claim = await this.client.db.client.boostMilestone.updateMany({
    where: { ...where, NOT: { tiers: { has: tier.id } } },
    data: { tiers: { push: tier.id } },
   });
   if (claim.count !== 1 || !crossedRecently(tier, stats)) continue;

   await this.post(settings, AnnounceKind.Milestone, userId, stats, tier);
  }

  if (!stats.run || !key || monthsOf(stats.run.days) < 1 || announced.monthKey === key) return;

  const claim = await this.client.db.client.boostMilestone.updateMany({
   where: { ...where, OR: [{ monthKey: null }, { monthKey: { not: key } }] },
   data: { monthKey: key },
  });
  if (claim.count === 1 && monthCrossedRecently(stats.run)) {
   await this.post(settings, AnnounceKind.Monthly, userId, stats);
  }
 };

 levelChanged = async (settings: BoosterRoleSettings, level: number): Promise<void> => {
  if (settings.lastLevel === null) {
   await this.client.db.client.boosterRoleSettings.updateMany({
    where: { guild: settings.guild, lastLevel: null },
    data: { lastLevel: level },
   });
   return;
  }

  const claim = await this.client.db.client.boosterRoleSettings.updateMany({
   where: { guild: settings.guild, lastLevel: { not: level } },
   data: { lastLevel: level },
  });
  if (claim.count === 1) await this.post(settings, AnnounceKind.Level, null, null);
 };

 private post = async (
  settings: BoosterRoleSettings,
  kind: AnnounceKind,
  userId: string | null,
  stats: BoostStats | null,
  tier?: BoosterRole,
 ): Promise<void> => {
  const config = kinds[kind];
  if (!config.enabled(settings)) return;

  const dm = kind === AnnounceKind.Thanks;
  if (!dm && !settings.notifChannels.length) return;

  const user = userId ? await this.resolveUser(settings.guild, userId) : null;
  if (userId && !user) return;

  const channels = dm && user ? await this.dmChannel(settings.guild, user.id) : settings.notifChannels;
  if (!channels.length) return;

  const t = await this.plugin.t(settings.guild);
  const content = await resolveSavedContent.call(
   this.client,
   settings.guild,
   config.refs(settings),
  );
  const vars = await this.buildVars(settings.guild, user, stats, tier, t, content);

  const payload = new MessagePayload(this.client, { origin, reason: `Boost ${kind} announcement` })
   .setAPI(await this.plugin.getAPI(settings.guild))
   .setAllowedMentionsRoles([])
   .setAllowedMentionsUsers(user ? [user.id] : [])
   .setSendTo([{ channel: channels, guildId: settings.guild }]);

  if (content?.components) {
   payload
    .setComponents(interpolate(content.components, vars))
    .addFlags(MessageFlags.IsComponentsV2);
  } else {
   const embed: APIEmbed = content?.embed
    ? interpolate(content.embed, vars)
    : { description: config.fallback(t, vars) };
   payload.setEmbeds([embed]);
  }

  await payload.send();
 };

 private dmChannel = async (guildId: string, userId: string): Promise<string[]> => {
  const api = await this.plugin.getAPI(guildId);
  const dm = await api.users.createDM(userId, { origin, reason: 'Booster thank-you DM' });

  return dm instanceof RequestHandlerError ? [] : [dm.id];
 };

 private resolveUser = async (guildId: string, userId: string): Promise<RUser | null> => {
  const api = await this.plugin.getAPI(guildId);
  const user = await api.users.get(userId, { origin, reason: 'Boost announcement' });

  return user instanceof RequestHandlerError ? null : user;
 };

 private boosterCount = async (guildId: string): Promise<number> => {
  const open = await this.client.db.client.boostTracker.findMany({
   where: { guild: guildId, end: null },
   distinct: ['user'],
   select: { user: true },
  });

  return open.length;
 };

 private buildVars = async (
  guildId: string,
  user: RUser | null,
  stats: BoostStats | null,
  tier: BoosterRole | undefined,
  t: BoostersTranslator,
  template: unknown,
 ): Promise<PlaceholderVars> => ({
  ...(user ? memberVars(user) : {}),
  ...(await serverVars.call(this, guildId)),
  ...(await memberCountVars.call(this.plugin, guildId, template)),
  boosters: String(await this.boosterCount(guildId)),
  days: String(stats?.totalDays ?? 0),
  months: String(monthsOf(stats?.totalDays ?? 0)),
  streak: String(monthsOf(stats?.run?.days ?? 0)),
  milestone: tier ? tierSpan(tier, t) : '',
 });
}

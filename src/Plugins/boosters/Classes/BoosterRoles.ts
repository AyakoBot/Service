import { RequestHandlerError } from '@ayako/api';
import type { BoosterRoleSettings } from '@ayako/database';

import type Client from '../../../Classes/Client.js';
import {
 partitionRoles,
 roleWriteContext,
 RoleWriteVerdict,
 type GuildRoleContext,
} from '../../../Util/roleHierarchy.js';
import { RoleWritePriority } from '../../../Util/roleWriteQueue.js';
import { arm as scheduleArm, isArmed, stripMarkerPrefix } from '../../../Util/schedule.js';
import { origin, sweepIntervalSeconds, sweepKey } from '../constants.js';
import type BoostersPlugin from '../Plugin.js';
import {
 boostStats,
 graceOf,
 selectTiers,
 tierEligible,
 tierPlanIsNoop,
 type TierPlan,
} from '../Util/boostDays.js';

export interface ApplyOptions {
 priority?: RoleWritePriority;
 settings?: BoosterRoleSettings | null;
 held?: string[];
 context?: GuildRoleContext;
}

export default class BoosterRoles {
 plugin: BoostersPlugin;
 client: Client;

 constructor(plugin: BoostersPlugin) {
  this.plugin = plugin;
  this.client = plugin.client;
 }

 settingsFor = async (guildId: string): Promise<BoosterRoleSettings | null> =>
  this.client.db.client.boosterRoleSettings.findFirst({
   where: { guild: guildId, active: true },
  });

 apply = async (guildId: string, userId: string, opts: ApplyOptions = {}): Promise<void> => {
  const settings = opts.settings ?? (await this.settingsFor(guildId));
  if (!settings) return;

  const [tiers, intervals] = await Promise.all([
   this.client.db.client.boosterRole.findMany({ where: { guild: guildId } }),
   this.plugin.ledger.intervals(guildId, userId),
  ]);
  if (!intervals.length) return;

  const stats = boostStats(intervals, Date.now(), graceOf(settings));
  await this.plugin.announcer
   .progress(settings, userId, tiers.filter((tier) => tierEligible(tier, stats)), stats)
   .catch((error: Error) => this.plugin.nonFatalError(error, 'boosters.progress'));

  const held = opts.held ?? (await this.heldRoles(guildId, userId));
  if (!held) return;

  const plan = selectTiers(tiers, stats, settings.roleMode, new Set(held));
  if (tierPlanIsNoop(plan)) return;

  const writable = await this.writablePlan(guildId, plan, opts.context);
  if (tierPlanIsNoop(writable)) return;

  const t = await this.plugin.t(guildId);

  const refusal = this.client.roleWrites.enqueue({
   guildId,
   userId,
   add: writable.add,
   remove: writable.remove,
   reason: t.reason.boosters(),
   priority: opts.priority ?? RoleWritePriority.Automation,
  });
  if (refusal) {
   this.plugin.nonFatalError(new Error(refusal), 'boosters.apply');
   return;
  }

  await this.plugin.logs.roleGrant(settings, userId, writable, stats.totalDays);
 };

 roleContext = async (guildId: string): Promise<GuildRoleContext> => {
  const api = await this.plugin.getAPI(guildId);
  return roleWriteContext.call(this.client, guildId, api.botId);
 };

 private writablePlan = async (
  guildId: string,
  plan: TierPlan,
  cached?: GuildRoleContext,
 ): Promise<TierPlan> => {
  const context = cached ?? (await this.roleContext(guildId));
  const base = { guildId, index: context.index, bot: context.bot };

  const add = partitionRoles({ ...base, roleIds: plan.add });
  const remove = partitionRoles({ ...base, roleIds: plan.remove });
  const rejected = new Map([...add.rejected, ...remove.rejected]);

  if (rejected.size) this.reportRejections(guildId, rejected);

  return { add: add.ok, remove: remove.ok };
 };

 private reportRejections = (guildId: string, rejected: Map<string, RoleWriteVerdict>): void => {
  const missingPermission = [...rejected.values()].includes(
   RoleWriteVerdict.BotMissingPermission,
  );

  const detail = missingPermission
   ? RoleWriteVerdict.BotMissingPermission
   : [...rejected].map(([roleId, verdict]) => `${roleId}=${verdict}`).join(', ');

  this.plugin.nonFatalError(new Error(detail), `boosters.apply in guild ${guildId}`);
 };

 private heldRoles = async (guildId: string, userId: string): Promise<string[] | null> => {
  const cached = await this.client.cache.members.get(guildId, userId);
  if (cached) return cached.roles;

  const api = await this.plugin.getAPI(guildId);
  const member = await api.guilds.getMember(guildId, userId, {
   origin,
   reason: 'Booster milestone sweep',
   silent: true,
  });

  return member instanceof RequestHandlerError ? null : member.roles;
 };

 arm = async (): Promise<void> => {
  await scheduleArm.call(this.client, sweepKey, sweepKey, sweepIntervalSeconds);
 };

 reconcile = async (): Promise<void> => {
  if (await isArmed.call(this.client, sweepKey)) return;
  await this.arm();
 };

 onScheduleExpired = async (rawKey: string): Promise<void> => {
  if (!this.plugin.isEnabled()) return;
  if (stripMarkerPrefix(rawKey) !== sweepKey) return;

  await this.arm();
  await this.sweep().catch((error: Error) =>
   this.plugin.nonFatalError(error, 'boosters.sweep'),
  );
 };

 sweep = async (): Promise<void> => {
  const rows = await this.client.db.client.boosterRoleSettings.findMany({
   where: { active: true },
  });

  const active = rows.filter((row) => this.plugin.pilotGuilds.includes(row.guild)); // TODO: remove

  for (const row of active) {
   await this.sweepGuild(row).catch((error: Error) =>
    this.plugin.nonFatalError(error, 'boosters.sweepGuild'),
   );
  }
 };

 sweepGuild = async (settings: BoosterRoleSettings): Promise<void> => {
  const tracked = await this.client.db.client.boostTracker.findMany({
   where: { guild: settings.guild },
   distinct: ['user'],
   select: { user: true },
  });
  if (settings.lastLevel === null) {
   const guild = await this.client.cache.guilds.get(settings.guild);
   if (guild) await this.plugin.announcer.levelChanged(settings, Number(guild.premium_tier));
  }

  if (!tracked.length) return;

  const [members, context] = await Promise.all([
   this.client.cache.members.getAll(settings.guild),
   this.roleContext(settings.guild),
  ]);
  const held = new Map(members.map((member) => [member.user_id, member.roles]));

  for (const { user } of tracked) {
   await this.apply(settings.guild, user, {
    priority: RoleWritePriority.Bulk,
    settings,
    held: held.get(user),
    context,
   }).catch((error: Error) => this.plugin.nonFatalError(error, 'boosters.sweepMember'));
  }
 };

 purgeGuild = async (guildId: string): Promise<void> => {
  await this.client.db.client.boosterRole.deleteMany({ where: { guild: guildId } });
 };
}

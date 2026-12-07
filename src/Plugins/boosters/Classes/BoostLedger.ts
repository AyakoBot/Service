import type { BoostTracker } from '@ayako/database';

import type Client from '../../../Classes/Client.js';
import { mintId } from '../../../Util/mintId.js';
import { RoleWritePriority } from '../../../Util/roleWriteQueue.js';
import type BoostersPlugin from '../Plugin.js';
import { ledgerIsCurrent } from '../Util/boostDays.js';

export default class BoostLedger {
 plugin: BoostersPlugin;
 client: Client;

 constructor(plugin: BoostersPlugin) {
  this.plugin = plugin;
  this.client = plugin.client;
 }

 intervals = async (guildId: string, userId: string): Promise<BoostTracker[]> =>
  this.client.db.client.boostTracker.findMany({ where: { guild: guildId, user: userId } });

 openIntervals = async (guildId: string, userId: string): Promise<BoostTracker[]> =>
  this.client.db.client.boostTracker.findMany({
   where: { guild: guildId, user: userId, end: null },
  });

 startedAt = (premiumSince: string | null | undefined, fallback: number): number => {
  const parsed = premiumSince ? Date.parse(premiumSince) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
 };

 started = async (
  guildId: string,
  userId: string,
  premiumSince: string | null | undefined,
  now = Date.now(),
 ): Promise<boolean> => {
  const start = this.startedAt(premiumSince, now);
  const open = await this.openIntervals(guildId, userId);
  if (ledgerIsCurrent(open, start)) return false;

  const db = this.client.db.client;

  await db.$transaction([
   db.boostTracker.updateMany({
    where: { guild: guildId, user: userId, end: null, start: { not: start } },
    data: { end: now },
   }),
   db.boostTracker.upsert({
    where: { guild_user_start: { guild: guildId, user: userId, start } },
    create: { id: mintId(), guild: guildId, user: userId, start, end: null },
    update: { end: null },
   }),
  ]);

  return true;
 };

 ended = async (guildId: string, userId: string, now = Date.now()): Promise<boolean> => {
  const res = await this.client.db.client.boostTracker.updateMany({
   where: { guild: guildId, user: userId, end: null },
   data: { end: now },
  });

  return res.count > 0;
 };

 purgeGuild = async (guildId: string): Promise<void> => {
  await this.client.db.client.boostTracker.deleteMany({ where: { guild: guildId } });
 };

 reconcile = async (guildId?: string): Promise<void> => {
  const rows = await this.client.db.client.boosterRoleSettings.findMany({
   where: { active: true, ...(guildId ? { guild: guildId } : {}) },
  });

  await Promise.all(
   rows
    .filter((row) => this.plugin.pilotGuilds.includes(row.guild)) // TODO: remove
    .map((row) =>
     this.reconcileGuild(row.guild).catch((error: Error) =>
      this.plugin.nonFatalError(error, 'boosters.ledger.reconcile'),
     ),
    ),
  );
 };

 private reconcileGuild = async (guildId: string): Promise<void> => {
  const members = await this.client.cache.members.getAll(guildId);
  if (!members.length) return;

  const now = Date.now();
  const boosting = new Map(
   members
    .filter((member) => !!member.premium_since)
    .map((member) => [member.user_id, String(member.premium_since)]),
  );

  const open = await this.client.db.client.boostTracker.findMany({
   where: { guild: guildId, end: null },
  });

  for (const userId of new Set(open.map((row) => row.user))) {
   if (boosting.has(userId) || !(await this.ended(guildId, userId, now))) continue;

   await this.plugin.boosters.apply(guildId, userId, { priority: RoleWritePriority.Bulk });
  }

  for (const [userId, premiumSince] of boosting) {
   if (!(await this.started(guildId, userId, premiumSince, now))) continue;

   await this.plugin.boosters.apply(guildId, userId, { priority: RoleWritePriority.Bulk });
  }
 };
}

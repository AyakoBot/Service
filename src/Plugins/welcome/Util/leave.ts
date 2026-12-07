import { AuditLogEvent, type APIUser } from 'discord-api-types/v10';

import {
 arm,
 claim,
 dataKey,
 isArmed,
 scanDataKeys,
 stripDataPrefix,
 stripMarkerPrefix,
} from '../../../Util/schedule.js';
import { GreetingKind } from '../Classes/Enums.js';
import type WelcomePlugin from '../Plugin.js';

import sendGreeting from './sendWelcome.js';

export const involuntaryActions = [
 AuditLogEvent.MemberKick,
 AuditLogEvent.MemberPrune,
 AuditLogEvent.MemberBanAdd,
];

const markerTtlSeconds = 60;
const settleSeconds = 3;
const goodbyePrefix = 'welcome:goodbye:';

type PendingGoodbye = { guildId: string; user: APIUser };

const markerKey = (guildId: string, userId: string) => `welcome:involuntary:${guildId}:${userId}`;

export const markInvoluntary = function (this: WelcomePlugin, guildId: string, userId: string) {
 return this.client.cache.cacheDb.set(markerKey(guildId, userId), '1', 'EX', markerTtlSeconds);
};

const leftInvoluntarily = async function (this: WelcomePlugin, guildId: string, userId: string) {
 const key = markerKey(guildId, userId);
 const marked = await this.client.cache.cacheDb.get(key);
 if (marked) {
  await this.client.cache.cacheDb.del(key);
  return true;
 }

 return !!(await this.client.cache.bans.get(guildId, userId));
};

export const queueGoodbye = function (this: WelcomePlugin, guildId: string, user: APIUser) {
 const pending: PendingGoodbye = { guildId, user };
 return arm.call(
  this.client,
  `${goodbyePrefix}${guildId}:${user.id}`,
  JSON.stringify(pending),
  settleSeconds,
 );
};

export const goodbyeExpired = async function (this: WelcomePlugin, rawKey: string) {
 const key = stripMarkerPrefix(rawKey);
 if (!key.startsWith(goodbyePrefix)) return;

 const raw = await claim.call(this.client, key);
 if (!raw || !this.isEnabled()) return;

 const { guildId, user } = JSON.parse(raw) as PendingGoodbye;
 if (await leftInvoluntarily.call(this, guildId, user.id)) return;

 await sendGreeting.call(this, GreetingKind.Goodbye, guildId, user);
};

export const reconcileGoodbyes = async function (this: WelcomePlugin) {
 const raws = await scanDataKeys.call(this.client, `${dataKey(goodbyePrefix)}*`);

 for (const raw of raws) {
  const key = stripDataPrefix(raw);
  if (!(await isArmed.call(this.client, key))) await goodbyeExpired.call(this, key);
 }
};

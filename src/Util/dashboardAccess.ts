import { INDETERMINATE_PERMS } from '@ayako/api';
import type { RChannel } from '@ayako/utility';
import { PermissionFlagsBits } from 'discord-api-types/v10';

import type Plugin from '../Classes/abstracts/Plugin.js';
import base from '../Languages/en-GB.json' with { type: 'json' };
import { hasManageGuild } from '../Plugins/settings/Util/authorizeSettings.js';
import { BridgeError } from '../Plugins/settings/Util/bridgeGuard.js';

import createTranslator from './translator.js';

export type Permission = keyof typeof PermissionFlagsBits;

type AccessHost = Pick<Plugin, 'client' | 'getAPI' | 'isLiveFor'>;

export type ActionCard = {
 title: string;
 rows: { label: string; value: string }[];
 consequences: string[];
 channels: string[];
};

export type ActionResult = { result: Record<string, number | boolean>; summary: string };

const refusals = createTranslator(base).t.refusals;

const holds = (allow: bigint, perms: Permission[]) =>
 (allow & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator ||
 perms.every((name) => (allow & PermissionFlagsBits[name]) === PermissionFlagsBits[name]);

const resolved = (perms: bigint) => {
 if (perms === INDETERMINATE_PERMS) {
  throw new BridgeError(422, 'Try again', undefined, refusals.tryAgain());
 }
 return perms;
};

export const resolveChannel = async function (
 this: AccessHost,
 guildId: string,
 channelId: string,
): Promise<RChannel> {
 const channel = await this.client.cache.channels.get(channelId);
 if (!channel || channel.guild_id !== guildId) {
  throw new BridgeError(404, 'Unknown channel', undefined, refusals.unknownChannel());
 }
 return channel;
};

export const assertDashboardAccess = async function (
 this: AccessHost,
 guildId: string,
 userId: string,
): Promise<void> {
 if (!this.isLiveFor(guildId)) {
  throw new BridgeError(404, 'Unknown setting', undefined, refusals.unknownSetting());
 }

 const { hydrator } = (await this.getAPI(guildId)).guilds.util;
 const perms = resolved(await hydrator.guildPerms(guildId, userId));
 if (!hasManageGuild(perms)) {
  throw new BridgeError(403, 'Missing Manage Server', undefined, refusals.missingManageServer());
 }
};

export const assertChannelAccess = async function (
 this: AccessHost,
 guildId: string,
 userId: string,
 channelId: string,
 perms: Permission[],
): Promise<void> {
 await resolveChannel.call(this, guildId, channelId);

 const api = await this.getAPI(guildId);
 const allows = await Promise.all(
  [userId, api.botId].map((id) => api.guilds.util.hydrator.channelPerms(guildId, id, channelId)),
 );
 if (!allows.map(resolved).every((allow) => holds(allow, perms))) {
  throw new BridgeError(403, 'Missing access', undefined, refusals.missingAccess());
 }
};

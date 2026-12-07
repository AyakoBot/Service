import { getGuildPerms } from '@ayako/utility';
import { ApplicationCommandPermissionType, PermissionFlagsBits } from '@discordjs/core';

import type RPPlugin from '../Plugin.js';

import resolveGuildCommandPermissions from './resolveGuildCommandPermissions.js';

const findGuildSlashCommand = async function (
 this: RPPlugin,
 guildId: string,
 commandName: string,
) {
 const appId = (await this.client.getBotIdForGuildId(guildId)) || '0';
 const matches = (name: string) => name.replace(/-/g, '') === commandName;

 const guildCommand = (await this.client.cache.guildCommands.getAll(guildId, appId)).find((c) =>
  matches(c.name),
 );
 if (guildCommand) return guildCommand;

 return (await this.client.cache.commands.getAll(appId)).find((c) => matches(c.name)) ?? null;
};

const getCommandPerms = async function (this: RPPlugin, guildId: string, commandId: string) {
 const guildPerms = await resolveGuildCommandPermissions.call(this, guildId);

 if (!guildPerms) return undefined;
 return guildPerms.filter((p) => p.command_id === commandId);
};

const getMemberPerms = async function (this: RPPlugin, guildId: string, userId: string) {
 return (await getGuildPerms.call(this.client.cache, guildId, userId)).response;
};

const getMemberRoles = async function (this: RPPlugin, guildId: string, userId: string) {
 return (await this.client.cache.members.get(guildId, userId))?.roles ?? [];
};

export default async function checkCommandPermissions(
 this: RPPlugin,
 message: { guildId: string; authorId: string; channelId: string },
 commandName: string,
): Promise<{ can: boolean; debugNum: number }> {
 const slashCommand = await findGuildSlashCommand.call(this, message.guildId, commandName);
 if (!slashCommand) return { can: true, debugNum: 1 };

 const commandPerms = await getCommandPerms.call(this, message.guildId, slashCommand.id);
 const memberPerms = await getMemberPerms.call(this, message.guildId, message.authorId);
 const memberRoles = await getMemberRoles.call(this, message.guildId, message.authorId);
 const defaultPerms = slashCommand.default_member_permissions
  ? BigInt(slashCommand.default_member_permissions)
  : null;
 const isAdmin = (memberPerms & PermissionFlagsBits.Administrator) !== 0n;
 const hasAllDefault =
  defaultPerms !== null && (isAdmin || (memberPerms & defaultPerms) === defaultPerms);
 const hasAnyDefault =
  defaultPerms !== null && defaultPerms !== 0n && (isAdmin || (memberPerms & defaultPerms) !== 0n);

 if (!commandPerms && defaultPerms !== null && hasAllDefault) return { can: true, debugNum: 13 };
 if (!commandPerms?.length && (defaultPerms === null || hasAnyDefault)) {
  return { can: true, debugNum: 2 };
 }
 if (!commandPerms?.length) return { can: false, debugNum: 5 };

 const userPermission = commandPerms.find(
  (p) => p.type === ApplicationCommandPermissionType.User && p.id === message.authorId,
 );
 if (userPermission) return { can: userPermission.permission, debugNum: 11 };

 const channelPermissions = commandPerms.filter(
  (p) => p.type === ApplicationCommandPermissionType.Channel,
 );
 const channelPermission = channelPermissions.find((p) => p.id === message.channelId);
 const allChannelPermission = channelPermissions.find((p) => p.id === message.guildId);

 if (channelPermission && !channelPermission.permission) return { can: false, debugNum: 6 };
 if (allChannelPermission && allChannelPermission.permission && !channelPermission?.permission) {
  return { can: false, debugNum: 7 };
 }

 const rolePermissions = commandPerms.filter(
  (p) => p.type === ApplicationCommandPermissionType.Role,
 );
 const everyonePermission = rolePermissions.find((p) => p.id === message.guildId);
 const rolePermission = rolePermissions.filter((p) => memberRoles.includes(p.id));

 if (rolePermission.find((p) => p.permission)) return { can: true, debugNum: 9 };
 if (rolePermission.find((p) => !p.permission)) return { can: false, debugNum: 14 };

 if (!everyonePermission && defaultPerms !== null && !hasAnyDefault) {
  return { can: false, debugNum: 12 };
 }
 if (everyonePermission && !everyonePermission.permission) return { can: false, debugNum: 8 };

 return { can: true, debugNum: 10 };
}

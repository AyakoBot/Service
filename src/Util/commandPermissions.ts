import { ApplicationCommandPermissionType, PermissionFlagsBits } from '@discordjs/core';
import { ChannelType, type APIApplicationCommandPermission } from 'discord-api-types/v10';

export type CommandPermissionInput = {
 guildId: string;
 channelId: string;
 userId: string;
 roles: string[];
 permissions: bigint;
 defaultMemberPermissions: string | null;
 command: APIApplicationCommandPermission[];
 app: APIApplicationCommandPermission[];
};

const threadTypes: ChannelType[] = [
 ChannelType.AnnouncementThread,
 ChannelType.PublicThread,
 ChannelType.PrivateThread,
];

const ofType = (
 overwrites: APIApplicationCommandPermission[],
 type: ApplicationCommandPermissionType,
) => overwrites.filter((o) => o.type === type);

const channelRule = (
 overwrites: APIApplicationCommandPermission[],
 input: CommandPermissionInput,
) => {
 const channels = ofType(overwrites, ApplicationCommandPermissionType.Channel);
 const allChannels = String(BigInt(input.guildId) - 1n);

 return (
  channels.find((o) => o.id === input.channelId) ?? channels.find((o) => o.id === allChannels)
 )?.permission;
};

const memberRule = (
 overwrites: APIApplicationCommandPermission[],
 input: CommandPermissionInput,
) => {
 const user = ofType(overwrites, ApplicationCommandPermissionType.User).find(
  (o) => o.id === input.userId,
 );
 if (user) return user.permission;

 const roles = ofType(overwrites, ApplicationCommandPermissionType.Role);
 const held = roles.filter((o) => o.id !== input.guildId && input.roles.includes(o.id));
 if (held.length) return held.some((o) => o.permission);

 return roles.find((o) => o.id === input.guildId)?.permission;
};

const meetsDefault = ({ defaultMemberPermissions, permissions }: CommandPermissionInput) => {
 if (defaultMemberPermissions === null) return true;

 const required = BigInt(defaultMemberPermissions);
 return required !== 0n && (permissions & required) === required;
};

export const commandChannelId = (channel: {
 id: string;
 type: ChannelType;
 // eslint-disable-next-line @typescript-eslint/naming-convention
 parent_id?: string | null;
}) => (threadTypes.includes(channel.type) && channel.parent_id ? channel.parent_id : channel.id);

export default (input: CommandPermissionInput): boolean => {
 const { Administrator } = PermissionFlagsBits;
 if ((input.permissions & Administrator) === Administrator) return true;
 if ((channelRule(input.command, input) ?? channelRule(input.app, input)) === false) return false;

 const commandMember = memberRule(input.command, input);
 if (commandMember !== undefined) return commandMember;
 if (memberRule(input.app, input) === false) return false;

 return meetsDefault(input);
};

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ApplicationCommandPermissionType, PermissionFlagsBits } from '@discordjs/core';
import { ChannelType, type APIApplicationCommandPermission } from 'discord-api-types/v10';

import canUseCommand, {
 commandChannelId,
 type CommandPermissionInput,
} from './commandPermissions.js';

const guild = '200000000000000000';
const allChannels = '199999999999999999';
const channel = '300000000000000000';
const parent = '310000000000000000';
const user = '400000000000000000';
const role = '500000000000000000';
const otherRole = '510000000000000000';
const manageGuild = PermissionFlagsBits.ManageGuild;

const { Channel, Role, User } = ApplicationCommandPermissionType;

const ow = (
 type: ApplicationCommandPermissionType,
 id: string,
 permission: boolean,
): APIApplicationCommandPermission => ({ type, id, permission });

const input = (over: Partial<CommandPermissionInput> = {}): CommandPermissionInput => ({
 guildId: guild,
 channelId: channel,
 userId: user,
 roles: [role, otherRole],
 permissions: 0n,
 defaultMemberPermissions: String(manageGuild),
 command: [],
 app: [],
 ...over,
});

test('administrator is always allowed', () => {
 assert.equal(
  canUseCommand(
   input({
    permissions: PermissionFlagsBits.Administrator,
    defaultMemberPermissions: '0',
    command: [ow(Channel, channel, false), ow(User, user, false)],
   }),
  ),
  true,
 );
});

test('no overwrites and null default permissions allows everyone', () => {
 assert.equal(canUseCommand(input({ defaultMemberPermissions: null })), true);
});

test('default permissions of 0 deny every non-admin', () => {
 assert.equal(
  canUseCommand(input({ defaultMemberPermissions: '0', permissions: manageGuild })),
  false,
 );
});

test('default permissions need every bit', () => {
 const both = String(manageGuild | PermissionFlagsBits.BanMembers);
 assert.equal(canUseCommand(input({ permissions: manageGuild })), true);
 assert.equal(canUseCommand(input()), false);
 assert.equal(
  canUseCommand(input({ defaultMemberPermissions: both, permissions: manageGuild })),
  false,
 );
});

test('command channel deny blocks even a command user allow', () => {
 assert.equal(
  canUseCommand(input({ command: [ow(Channel, channel, false), ow(User, user, true)] })),
  false,
 );
});

test('command channel allow only continues to the member checks', () => {
 assert.equal(canUseCommand(input({ command: [ow(Channel, channel, true)] })), false);
 assert.equal(
  canUseCommand(
   input({
    permissions: manageGuild,
    command: [ow(Channel, channel, true), ow(User, user, false)],
   }),
  ),
  false,
 );
});

test('command all-channels overwrite uses guild id minus one', () => {
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, command: [ow(Channel, allChannels, false)] })),
  false,
 );
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, command: [ow(Channel, guild, false)] })),
  true,
 );
});

test('command channel overwrite beats the command all-channels overwrite', () => {
 assert.equal(
  canUseCommand(
   input({
    permissions: manageGuild,
    command: [ow(Channel, allChannels, false), ow(Channel, channel, true)],
   }),
  ),
  true,
 );
});

test('app channel deny applies when the command has no channel overwrite', () => {
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, app: [ow(Channel, channel, false)] })),
  false,
 );
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, app: [ow(Channel, allChannels, false)] })),
  false,
 );
});

test('command channel overwrite overrides the app channel overwrite', () => {
 assert.equal(
  canUseCommand(
   input({
    permissions: manageGuild,
    command: [ow(Channel, channel, true)],
    app: [ow(Channel, channel, false)],
   }),
  ),
  true,
 );
});

test('command user allow grants without default permissions', () => {
 assert.equal(canUseCommand(input({ command: [ow(User, user, true)] })), true);
});

test('command user deny refuses despite default permissions', () => {
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, command: [ow(User, user, false)] })),
  false,
 );
});

test('command user overwrite outranks role overwrites', () => {
 assert.equal(
  canUseCommand(input({ command: [ow(User, user, false), ow(Role, role, true)] })),
  false,
 );
});

test('command role allow wins over command role deny', () => {
 assert.equal(
  canUseCommand(input({ command: [ow(Role, role, false), ow(Role, otherRole, true)] })),
  true,
 );
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, command: [ow(Role, role, false)] })),
  false,
 );
});

test('command role overwrite outranks the command everyone overwrite', () => {
 assert.equal(
  canUseCommand(input({ command: [ow(Role, guild, false), ow(Role, role, true)] })),
  true,
 );
});

test('command everyone overwrite decides when no user or role overwrite matches', () => {
 assert.equal(canUseCommand(input({ command: [ow(Role, guild, true)] })), true);
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, command: [ow(Role, guild, false)] })),
  false,
 );
});

test('command overwrites for other members fall through to the app level', () => {
 assert.equal(
  canUseCommand(
   input({
    permissions: manageGuild,
    command: [ow(User, '999', true), ow(Role, '998', true)],
    app: [ow(User, user, false)],
   }),
  ),
  false,
 );
});

test('app user allow still needs default permissions', () => {
 assert.equal(canUseCommand(input({ app: [ow(User, user, true)] })), false);
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, app: [ow(User, user, true)] })),
  true,
 );
});

test('app user deny refuses despite default permissions', () => {
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, app: [ow(User, user, false)] })),
  false,
 );
});

test('app role deny refuses unless another app role allows', () => {
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, app: [ow(Role, role, false)] })),
  false,
 );
 assert.equal(
  canUseCommand(
   input({ permissions: manageGuild, app: [ow(Role, role, false), ow(Role, otherRole, true)] }),
  ),
  true,
 );
});

test('app everyone deny refuses despite default permissions', () => {
 assert.equal(
  canUseCommand(input({ permissions: manageGuild, app: [ow(Role, guild, false)] })),
  false,
 );
});

test('command member overwrite overrides the app member overwrite', () => {
 assert.equal(
  canUseCommand(input({ command: [ow(User, user, true)], app: [ow(User, user, false)] })),
  true,
 );
});

test('threads are checked against their parent channel', () => {
 assert.equal(
  commandChannelId({ id: channel, type: ChannelType.PublicThread, parent_id: parent }),
  parent,
 );
 assert.equal(
  commandChannelId({ id: channel, type: ChannelType.PrivateThread, parent_id: parent }),
  parent,
 );
 assert.equal(
  commandChannelId({ id: channel, type: ChannelType.GuildText, parent_id: parent }),
  channel,
 );
});

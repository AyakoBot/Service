/* eslint-disable @typescript-eslint/naming-convention */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';
import { ApplicationCommandPermissionType, PermissionFlagsBits } from '@discordjs/core';
import { ChannelType, type APIMessageComponentInteraction } from 'discord-api-types/v10';

import { GiveawayErrors } from '../Classes/DBGiveaway.js';
import { commandName } from '../Classes/Routes.js';
import type GiveawaysPlugin from '../Plugin.js';

import requireCommandPerms from './requireCommandPerms.js';

const guildId = '1000';
const appId = 'APP';
const manageGuild = String(PermissionFlagsBits.ManageGuild);

const roleRow = (permission: boolean, commandId = 'CMD', guild = guildId) => ({
 id: 'R',
 type: ApplicationCommandPermissionType.Role,
 permission,
 command_id: commandId,
 guild_id: guild,
});

const fetchedEntry = (permission: boolean, commandId = 'CMD') => ({
 id: commandId,
 application_id: appId,
 guild_id: guildId,
 permissions: [{ id: 'R', type: ApplicationCommandPermissionType.Role, permission }],
});

interface Setup {
 guildCommands?: { id: string; name: string; default_member_permissions: string | null }[];
 commands?: { id: string; name: string; default_member_permissions: string | null }[];
 cached?: ReturnType<typeof roleRow>[];
 fetched?: ReturnType<typeof fetchedEntry>[];
 fail?: boolean;
 botId?: string;
}

const giveawayCommand = { id: 'CMD', name: commandName, default_member_permissions: manageGuild };

const setup = ({
 guildCommands = [],
 commands = [giveawayCommand],
 cached = [],
 fetched = [],
 fail,
 botId = appId,
}: Setup) => {
 const calls = { fetches: 0, sets: [] as string[][] };
 const api = {
  botId,
  applicationCommands: {
   getGuildCommandsPermissions: async () => {
    calls.fetches += 1;
    return fail ? new RequestHandlerError({ guildId }, 'down') : fetched;
   },
  },
 };
 const plugin = {
  getInteractionAPI: async () => api,
  api: async () => api,
  client: {
   cache: {
    guildCommands: { getAll: async () => guildCommands },
    commands: { getAll: async () => commands },
    commandPermissions: {
     getAll: async () => cached,
     set: async (perm: { id: string }, guild: string, commandId: string) => {
      calls.sets.push([perm.id, guild, commandId]);
      return true;
     },
    },
   },
  },
 } as unknown as GiveawaysPlugin;

 return { plugin, calls };
};

const press = (permissions = '0') =>
 ({
  application_id: appId,
  guild_id: guildId,
  channel: { id: 'C', type: ChannelType.GuildText },
  member: { user: { id: 'U' }, roles: ['R'], permissions },
 }) as unknown as APIMessageComponentInteraction;

const run = (plugin: GiveawaysPlugin, permissions?: string) =>
 requireCommandPerms.call(plugin, press(permissions));

const refused = { message: GiveawayErrors.youNoPerms };

test('falls back to Manage Server when /giveaway cannot be found', async () => {
 const { plugin, calls } = setup({ commands: [] });
 await assert.rejects(run(plugin), refused);
 await run(plugin, manageGuild);
 assert.equal(calls.fetches, 0);
});

test('prefers the guild /giveaway over the global one', async () => {
 const guildCommand = { ...giveawayCommand, id: 'GCMD' };
 const { plugin } = setup({ guildCommands: [guildCommand], fetched: [fetchedEntry(true, 'GCMD')] });
 await run(plugin);
});

test('live overwrites win over stale cached rows', async () => {
 const staleAllow = setup({ cached: [roleRow(true)] });
 await assert.rejects(run(staleAllow.plugin), refused);
 assert.equal(staleAllow.calls.fetches, 1);

 const staleDeny = setup({ cached: [roleRow(false)] });
 await run(staleDeny.plugin, manageGuild);
});

test('caches the fetched overwrites and decides with them', async () => {
 const { plugin, calls } = setup({ fetched: [fetchedEntry(true)] });
 await run(plugin);
 assert.deepEqual(calls.sets, [['R', guildId, 'CMD']]);
});

test('falls back to cached rows of this guild when the fetch fails', async () => {
 const { plugin, calls } = setup({ fail: true, cached: [roleRow(true)] });
 await run(plugin);
 assert.equal(calls.fetches, 1);
});

test('ignores cached rows written for another guild', async () => {
 const { plugin } = setup({ fail: true, cached: [roleRow(true, 'CMD', '2000')] });
 await assert.rejects(run(plugin), refused);
});

test('leaves the decision to default perms when no API matches the application', async () => {
 const { plugin, calls } = setup({ botId: 'OTHER' });
 await assert.rejects(run(plugin), refused);
 await run(plugin, manageGuild);
 assert.equal(calls.fetches, 0);
});

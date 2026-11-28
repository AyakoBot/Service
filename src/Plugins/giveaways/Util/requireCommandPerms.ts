/* eslint-disable @typescript-eslint/naming-convention */
import { RequestHandlerError } from '@ayako/api';
import type {
 APIApplicationCommandPermission,
 APIMessageComponentInteraction,
} from 'discord-api-types/v10';

import canUseCommand, { commandChannelId } from '../../../Util/commandPermissions.js';
import { GiveawayErrors } from '../Classes/DBGiveaway.js';
import { commandName } from '../Classes/Routes.js';
import { origin } from '../constants.js';
import type GiveawaysPlugin from '../Plugin.js';

import requireManager from './requireManager.js';

type Overwrite = APIApplicationCommandPermission & { command_id: string };

const findCommand = async function (this: GiveawaysPlugin, guildId: string, appId: string) {
 const named = (c: { name: string }) => c.name === commandName;

 return (
  (await this.client.cache.guildCommands.getAll(guildId, appId)).find(named) ??
  (await this.client.cache.commands.getAll(appId)).find(named)
 );
};

const invokerAPI = async function (this: GiveawaysPlugin, cmd: APIMessageComponentInteraction) {
 const invoker = await this.getInteractionAPI(cmd);
 if (invoker.botId === cmd.application_id) return invoker;

 const own = await this.api(cmd.guild_id ?? '');
 return own.botId === cmd.application_id ? own : null;
};

const fetchOverwrites = async function (
 this: GiveawaysPlugin,
 cmd: APIMessageComponentInteraction,
 guildId: string,
): Promise<Overwrite[] | null> {
 const api = await invokerAPI.call(this, cmd);
 if (!api) return null;

 const fetched = await api.applicationCommands.getGuildCommandsPermissions(guildId, {
  origin,
  reason: 'Checking /giveaway permissions for the reroll button',
 });
 if (fetched instanceof RequestHandlerError) return null;

 await Promise.all(
  fetched.flatMap((entry) =>
   entry.permissions.map((perm) =>
    this.client.cache.commandPermissions.set(perm, guildId, entry.id),
   ),
  ),
 );

 return fetched.flatMap((entry) =>
  entry.permissions.map((perm) => ({ ...perm, command_id: entry.id })),
 );
};

const cachedOverwrites = async function (
 this: GiveawaysPlugin,
 guildId: string,
): Promise<Overwrite[]> {
 const cached = await this.client.cache.commandPermissions.getAll(guildId);
 return cached.filter((o) => o.guild_id === guildId);
};

const readOverwrites = async function (
 this: GiveawaysPlugin,
 cmd: APIMessageComponentInteraction,
 guildId: string,
 commandId: string,
): Promise<Overwrite[]> {
 const overwrites =
  (await fetchOverwrites.call(this, cmd, guildId)) ?? (await cachedOverwrites.call(this, guildId));

 return overwrites.filter((o) => o.command_id === commandId || o.command_id === cmd.application_id);
};

export default async function (this: GiveawaysPlugin, cmd: APIMessageComponentInteraction) {
 const guildId = cmd.guild_id ?? '';
 const command = await findCommand.call(this, guildId, cmd.application_id);
 if (!command) {
  requireManager(cmd);
  return;
 }

 const overwrites = await readOverwrites.call(this, cmd, guildId, command.id);
 const allowed = canUseCommand({
  guildId,
  channelId: cmd.channel ? commandChannelId(cmd.channel) : '',
  userId: cmd.member?.user.id ?? '',
  roles: cmd.member?.roles ?? [],
  permissions: BigInt(cmd.member?.permissions ?? '0'),
  defaultMemberPermissions: command.default_member_permissions ?? null,
  command: overwrites.filter((o) => o.command_id === command.id),
  app: overwrites.filter((o) => o.command_id === cmd.application_id),
 });

 if (!allowed) throw new Error(GiveawayErrors.youNoPerms);
}

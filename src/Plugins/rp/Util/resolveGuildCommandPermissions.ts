import { RequestHandlerError } from '@ayako/api';

import type RPPlugin from '../Plugin.js';

const origin = 'RP Command Permissions';

export default async function resolveGuildCommandPermissions(this: RPPlugin, guildId: string) {
 let guildPerms = await this.client.cache.commandPermissions.getAll(guildId);

 if (!guildPerms.length) {
  const fetched = await (await this.getAPI(guildId)).applicationCommands
   .getGuildCommandsPermissions(guildId, {
    origin,
    reason: 'Resolving guild command permission overwrites for RP',
   })
   .then((res) => (res instanceof RequestHandlerError ? null : res));

  if (fetched) {
   await Promise.all(
    fetched.flatMap((command) =>
     command.permissions.map((perm) =>
      this.client.cache.commandPermissions.set(perm, guildId, command.id),
     ),
    ),
   );
   guildPerms = await this.client.cache.commandPermissions.getAll(guildId);
  }
 }

 return guildPerms.length ? guildPerms : undefined;
}

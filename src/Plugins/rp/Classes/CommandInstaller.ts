import { RequestHandlerError } from '@ayako/api';
import type { RPSetting } from '@ayako/database';
import { SlashCommandBuilder } from '@discordjs/builders';
import type { RESTPostAPIChatInputApplicationCommandsJSONBody } from '@discordjs/core';

import { interactions } from '../Constants/interactions.js';
import type RPPlugin from '../Plugin.js';
import { addActionOptions } from '../Util/actionCommandOptions.js';

export enum InstallOutcome {
 Installed = 'installed',
 CapReached = 'capReached',
 Failed = 'failed',
 AlreadyRunning = 'alreadyRunning',
}

const origin = 'CommandInstaller';

const dayStart = () => new Date().setHours(0, 0, 0, 0);

const installsInFlight = new Set<string>();

export default class CommandInstaller {
 plugin: RPPlugin;

 constructor(plugin: RPPlugin) {
  this.plugin = plugin;
 }

 buildGuildCommands = (): RESTPostAPIChatInputApplicationCommandsJSONBody[] =>
  interactions.map((entry) =>
   addActionOptions(
    new SlashCommandBuilder().setName(entry.name).setDescription(entry.desc),
    entry,
   ).toJSON(),
  );

 canEnable = (row: Pick<RPSetting, 'enableRuns' | 'enableRunsDay'>): boolean =>
  (Number(row.enableRunsDay) === dayStart() ? row.enableRuns < 2 : true);

 install = async (guildId: string, cipher?: string | null): Promise<InstallOutcome> => {
  if (installsInFlight.has(guildId)) return InstallOutcome.AlreadyRunning;
  installsInFlight.add(guildId);

  try {
   const row = await this.plugin.client.db.client.rPSetting.findFirst({
    where: { guild: guildId },
   });
   if (row && !this.canEnable(row)) return InstallOutcome.CapReached;

   const api = await this.plugin.getAPI(guildId, cipher);
   const existing = await api.applicationCommands.getGuildCommands(guildId, undefined, {
    origin,
    reason: 'Resolving existing RP guild commands before install',
   });

   if (existing instanceof RequestHandlerError) {
    this.plugin.nonFatalError(
     new Error('Failed to fetch guild commands for RP install', { cause: existing }),
     'CommandInstaller.install',
    );
    return InstallOutcome.Failed;
   }

   const bodies = this.buildGuildCommands();

   if (!existing.length) {
    const result = await api.applicationCommands.bulkOverwriteGuildCommands(guildId, bodies, {
     origin,
     reason: 'Installing RP guild commands',
    });

    if (result instanceof RequestHandlerError) {
     this.plugin.nonFatalError(
      new Error('Failed to bulk-install RP guild commands', { cause: result }),
      'CommandInstaller.install',
     );
     return InstallOutcome.Failed;
    }
   } else {
    const existingNames = new Set(existing.map((command) => command.name));
    const missing = bodies.filter((body) => !existingNames.has(body.name));

    const results = await Promise.all(
     missing.map((body) =>
      api.applicationCommands.createGuildCommand(guildId, body, {
       origin,
       reason: 'Installing missing RP guild command',
      }),
     ),
    );

    const failed = results.find((result) => result instanceof RequestHandlerError);
    if (failed) {
     this.plugin.nonFatalError(
      new Error('Failed to create RP guild command', { cause: failed }),
      'CommandInstaller.install',
     );
     return InstallOutcome.Failed;
    }
   }

   if (row) {
    const sameDay = Number(row.enableRunsDay) === dayStart();
    await this.plugin.client.db.client.rPSetting.updateMany({
     where: { guild: guildId },
     data: sameDay
      ? { enableRuns: { increment: 1 } }
      : { enableRuns: 1, enableRunsDay: dayStart() },
    });
   }

   return InstallOutcome.Installed;
  } finally {
   installsInFlight.delete(guildId);
  }
 };

 uninstall = async (guildId: string, cipher?: string | null): Promise<void> => {
  const api = await this.plugin.getAPI(guildId, cipher);
  const existing = await api.applicationCommands.getGuildCommands(guildId, undefined, {
   origin,
   reason: 'Resolving existing RP guild commands before uninstall',
  });

  if (existing instanceof RequestHandlerError) {
   this.plugin.nonFatalError(
    new Error('Failed to fetch guild commands for RP uninstall', { cause: existing }),
    'CommandInstaller.uninstall',
   );
   return;
  }

  const rpNames = new Set(interactions.map((entry) => entry.name));
  const allRp =
   existing.length === interactions.length && existing.every((c) => rpNames.has(c.name));

  if (allRp) {
   const result = await api.applicationCommands.bulkOverwriteGuildCommands(guildId, [], {
    origin,
    reason: 'Removing RP guild commands',
   });

   if (result instanceof RequestHandlerError) {
    this.plugin.nonFatalError(
     new Error('Failed to bulk-remove RP guild commands', { cause: result }),
     'CommandInstaller.uninstall',
    );
   }

   return;
  }

  const results = await Promise.all(
   existing
    .filter((command) => rpNames.has(command.name))
    .map((command) =>
     api.applicationCommands.deleteGuildCommand(guildId, command.id, {
      origin,
      reason: 'Removing RP guild command',
     }),
    ),
  );

  const failed = results.find((result) => result instanceof RequestHandlerError);
  if (failed) {
   this.plugin.nonFatalError(
    new Error('Failed to delete RP guild command', { cause: failed }),
    'CommandInstaller.uninstall',
   );
  }
 };
}

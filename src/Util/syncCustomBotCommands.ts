import { RequestHandlerError } from '@ayako/api';
import type {
 RESTPostAPIChatInputApplicationCommandsJSONBody,
 RESTPutAPIApplicationGuildCommandsJSONBody,
} from 'discord-api-types/v10';

import type Client from '../Classes/Client.js';

import universalCommands from './universalCommands.js';

type Target = { token: string; guildId: string };
type CommandBody = RESTPostAPIChatInputApplicationCommandsJSONBody;
type AnyPlugin = Client['plugins'][number];

const collectTargets = async function (this: Client) {
 const groups = new Map<string, Target & { plugins: AnyPlugin[] }>();

 await Promise.all(
  this.plugins.map(async (plugin) => {
   if (!plugin.getCustomBotTargets) return;

   const targets = await plugin.getCustomBotTargets().catch((error: Error) => {
    this.logger.error(`[CommandSync] ${plugin.name} target lookup failed: ${error.message}`);
    return [] as Target[];
   });

   targets.forEach((target) => {
    const key = `${target.token}:${target.guildId}`;
    const group = groups.get(key) ?? { ...target, plugins: [] };
    group.plugins.push(plugin);
    groups.set(key, group);
   });
  }),
 );

 return [...groups.values()];
};

const uniqueByName = (commands: CommandBody[]) => {
 const byName = new Map<string, CommandBody>();
 commands.forEach((command) => {
  if (!byName.has(command.name)) byName.set(command.name, command);
 });
 return [...byName.values()];
};

export default async function (this: Client): Promise<void> {
 const every = this.plugins.flatMap(
  (plugin) => plugin.getCommands().commands.map((command) => command.toJSON()) as CommandBody[],
 );
 const universal = universalCommands.call(this);
 const groups = await collectTargets.call(this);

 await Promise.all(
  groups.map(async ({ token, guildId, plugins }) => {
   const api = this.getTokenAPI(token, guildId);
   const perGuild = await Promise.all(
    this.plugins.map((plugin) =>
     (plugin.getGuildCommands?.(guildId, api.botId) ?? Promise.resolve([])).catch(
      (error: Error) => {
       this.logger.error(`[CommandSync] ${plugin.name} guild commands failed: ${error.message}`);
       return [] as CommandBody[];
      },
     ),
    ),
   );

   const body = uniqueByName([
    ...plugins.flatMap((plugin) =>
     plugin.customBotsAreGlobal
      ? every
      : (plugin.getCommands().commands.map((command) => command.toJSON()) as CommandBody[]),
    ),
    ...perGuild.flat(),
    ...universal,
   ]) as RESTPutAPIApplicationGuildCommandsJSONBody;
   if (!body.length) return;

   const result = await api.applicationCommands.bulkOverwriteGuildCommands(guildId, body, {
    origin: 'syncCustomBotCommands',
    reason: `Syncing ${plugins.map((plugin) => plugin.name).join(', ')} commands to a custom bot`,
   });

   if (result instanceof RequestHandlerError) return;

   this.logger.log(`[CommandSync] ${body.length} commands -> app ${api.botId} in guild ${guildId}`);
  }),
 );
}

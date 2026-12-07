import {
 ApplicationCommandOptionType,
 ApplicationCommandType,
 type APIApplicationCommand,
 type APIApplicationCommandBasicOption,
 type APIApplicationCommandSubcommandGroupOption,
 type APIApplicationCommandSubcommandOption,
} from 'discord-api-types/v10';

import { SettingsCategory } from '../../../Classes/abstracts/Plugin.js';
import type Client from '../../../Classes/Client.js';
import { modCommandName, settingsCommandName } from '../../../Util/buildCommandBody.js';
import type { Sentinel } from '../../../Util/sentinel.js';
import { interactions, type RPCommand } from '../../rp/Constants/interactions.js';
import { HelpCommand, HelpOption } from '../Classes/Commands.js';
import { blankSession, type SessionEntry } from '../Classes/HelpSession.js';
import {
 settingsFullName,
 type HelpPanelData,
 type HelpSettingsEntry,
} from '../Classes/HelpTypes.js';
import { HelpTopic, rpActionsName } from '../Classes/Topics.js';
import HelpPlugin from '../Plugin.js';

import { buildCatalog } from './catalog.js';
import { normalizeCommands } from './normalize.js';
import type { ViewContext } from './render.js';

export const mainBotTopics: Record<HelpTopic, string[]> = {
 [HelpTopic.Moderation]: ['mod', 'invites', 'appeal', 'confession-bans', 'Message History'],
 [HelpTopic.Info]: [
  'info',
  'user',
  'server',
  'membercount',
  'ping',
  HelpCommand.Plugins,
  'View Raw',
 ],
 [HelpTopic.Roles]: ['roles', 'self-roles', 'custom-role'],
 [HelpTopic.Leveling]: ['rank', 'leaderboard'],
 [HelpTopic.Economy]: ['balance', 'pay', 'baltop', 'shop', 'economy'],
 [HelpTopic.Fun]: ['rp', rpActionsName, 'images', 'confess', 'suggest', 'giveaway', 'event'],
 [HelpTopic.Channels]: ['vc', 'ticket', 'tag', 'Open Ticket'],
 [HelpTopic.Utility]: [
  'afk',
  'reminder',
  'emojis',
  'stickers',
  'embed-builder',
  'component-builder',
  'stp',
  'Stick Message',
  'Save GIF to welcome',
  'Save GIF to goodbye',
 ],
 [HelpTopic.Vote]: ['vote'],
 [HelpTopic.Other]: [],
};

const contextMenus: Record<string, ApplicationCommandType> = {
 'Message History': ApplicationCommandType.Message,
 'View Raw': ApplicationCommandType.Message,
 'Open Ticket': ApplicationCommandType.User,
 'Stick Message': ApplicationCommandType.Message,
 'Save GIF to welcome': ApplicationCommandType.Message,
 'Save GIF to goodbye': ApplicationCommandType.Message,
};

const subcommandsOf: Record<string, string[]> = {
 invites: ['list', 'delete', 'filter'],
 'confession-bans': ['add', 'remove', 'list'],
 info: ['user', 'server', 'role', 'channel', 'emoji', 'bot', 'invite', 'badges'],
 roles: ['add', 'remove', 'list'],
 'custom-role': ['create', 'edit', 'icon', 'delete', 'share'],
 leaderboard: ['levels', 'economy'],
 shop: ['view', 'buy'],
 economy: ['give', 'take', 'reset'],
 rp: ['block', 'unblock', 'blocks', 'stats'],
 images: ['cat', 'dog', 'fox', 'bunny'],
 giveaway: ['create', 'end', 'reroll', 'list', 'edit', 'cancel'],
 event: ['create', 'list'],
 vc: ['lock', 'unlock', 'limit', 'name', 'kick'],
 ticket: ['open', 'close', 'claim', 'add', 'remove'],
 tag: ['send', 'create', 'edit', 'delete', 'list'],
 afk: ['set', 'clear'],
 reminder: ['create', 'list', 'delete'],
 emojis: ['upload', 'list'],
 stickers: ['upload', 'list'],
};

const modGroups: Record<string, string[]> = {
 ban: ['add', 'remove', 'temp', 'soft', 'channel', 'list', 'check', 'mass'],
 mute: ['add', 'remove', 'temp', 'list', 'check', 'voice'],
 channel: ['lock', 'unlock', 'slowmode', 'ban', 'unban', 'hide'],
 clear: [
  'messages',
  'user',
  'bots',
  'links',
  'files',
  'embeds',
  'mentions',
  'between',
  'after',
  'before',
 ],
 strike: ['add', 'remove', 'list', 'clear', 'check'],
 warn: ['add', 'remove', 'list', 'clear'],
 role: ['add', 'remove', 'temp', 'list', 'check'],
 record: ['view', 'edit', 'delete', 'export'],
 nick: ['set', 'reset', 'freeze', 'unfreeze'],
};

const rpVerbs = [
 'awoo angry ayaya baka bath blush bonk comfy cry cuddle dance facepalm feed fluff handshake',
 'happy highfive holdhands hug kidnap kiss laugh lay lick lift nom pat peck poke pout quack run',
 'scream shake shrug sleep smile smug stare wag lapsleep think thumbsup tickle wave wink yawn',
 'woof nod nope spin sip kabedon confused bleh shock bite slap punch boop glomp nuzzle cheer clap',
 'salute pinch hold carry chase greet nya purr bow curtsy stretch',
].flatMap((line) => line.split(' '));

const rpActionCommands = ['actions-0', 'actions-1', 'actions-2'];

const settingNames = ['general', 'channels', 'roles', 'messages', 'limits', 'rewards'];

const userOption = (required: boolean): APIApplicationCommandBasicOption => ({
 name: 'user',
 description: 'The User this applies to',
 type: ApplicationCommandOptionType.User,
 required,
});

const reasonOption: APIApplicationCommandBasicOption = {
 name: 'reason',
 description: 'Why this happens, shown in the logs and to the User',
 type: ApplicationCommandOptionType.String,
 required: false,
};

const textOption: APIApplicationCommandBasicOption = {
 name: 'text',
 description: 'The text to Display',
 type: ApplicationCommandOptionType.String,
 required: false,
};

const describe = (name: string): string => `Manage ${name} for this server and its members`;

export const subcommand = (
 name: string,
 options: APIApplicationCommandBasicOption[],
): APIApplicationCommandSubcommandOption => ({
 name,
 description: describe(name),
 type: ApplicationCommandOptionType.Subcommand,
 options,
});

export const group = (
 name: string,
 options: APIApplicationCommandSubcommandOption[],
): APIApplicationCommandSubcommandGroupOption => ({
 name,
 description: describe(name),
 type: ApplicationCommandOptionType.SubcommandGroup,
 options,
});

export const slash = (
 name: string,
 options: APIApplicationCommand['options'],
): APIApplicationCommand =>
 ({
  id: `id-${name}`,
  application_id: 'app',
  name,
  description: describe(name),
  type: ApplicationCommandType.ChatInput,
  options,
 }) as APIApplicationCommand;

const contextMenu = (name: string, type: ApplicationCommandType): APIApplicationCommand =>
 ({
  id: `id-${name}`,
  application_id: 'app',
  name,
  description: '',
  type,
 }) as APIApplicationCommand;

const plainCommand = (name: string): APIApplicationCommand =>
 slash(
  name,
  subcommandsOf[name]?.map((leaf) => subcommand(leaf, [userOption(false)])) ?? [userOption(false)],
 );

const actionsCommands = (): APIApplicationCommand[] =>
 rpActionCommands.map((name, index) =>
  slash(
   name,
   rpVerbs.slice(index * 25, index * 25 + 25).map((verb) => subcommand(verb, [userOption(true)])),
  ),
 );

const settingsEntries = (): HelpSettingsEntry[] =>
 Object.values(SettingsCategory).flatMap((category, index) =>
  settingNames.slice(0, index < 2 ? 6 : 5).map((name) => ({
   category,
   name,
   description: `Configure ${name} for ${category}`,
   fullName: settingsFullName(category, name),
  })),
 );

const settingsCommand = (settings: HelpSettingsEntry[]): APIApplicationCommand =>
 slash(
  settingsCommandName,
  Object.values(SettingsCategory).map((category) =>
   group(
    category,
    settings
     .filter((entry) => entry.category === category)
     .map((entry) => subcommand(entry.name, [])),
   ),
  ),
 );

const helpCommand = (): APIApplicationCommand =>
 slash(HelpCommand.Help, [
  {
   name: HelpOption.Command,
   description: 'The Command to explain',
   type: ApplicationCommandOptionType.String,
   required: false,
  },
 ]);

const slashNames = (): string[] =>
 Object.values(mainBotTopics)
  .flat()
  .filter(
   (name) =>
    !(name in contextMenus) &&
    name !== rpActionsName &&
    name !== modCommandName &&
    name !== HelpCommand.Plugins,
  );

export const mainBotCommands = (): APIApplicationCommand[] => [
 slash(
  modCommandName,
  Object.entries(modGroups).map(([name, leaves]) =>
   group(
    name,
    leaves.map((leaf) => subcommand(leaf, [userOption(true), reasonOption])),
   ),
  ),
 ),
 ...slashNames().map(plainCommand),
 slash(HelpCommand.Plugins, []),
 ...actionsCommands(),
 helpCommand(),
 settingsCommand(settingsEntries()),
 ...Object.entries(contextMenus).map(([name, type]) => contextMenu(name, type)),
];

const verbOptions = (verb: RPCommand): APIApplicationCommandBasicOption[] => [
 ...(verb.users ? [userOption(verb.reqUser)] : []),
 textOption,
 ...(verb.users
  ? Array.from({ length: 5 }, (_, index) => ({ ...userOption(false), name: `user-${index}` }))
  : []),
];

export const v2GuildDescription = 'Registered by the old bot in this server';

export const v2GuildCommands = (): APIApplicationCommand[] => [
 ...interactions.map((verb) => ({
  ...slash(verb.name, verbOptions(verb)),
  description: verb.desc,
 })),
 { ...plainCommand('boosts'), description: v2GuildDescription },
 { ...plainCommand('tag'), description: v2GuildDescription },
];

export const mainBotData = (): HelpPanelData => ({
 surface: normalizeCommands(mainBotCommands()),
 settings: settingsEntries(),
 botId: '650691698409734151',
 botName: 'Ayako',
 degraded: false,
});

export const fleetData = (names: string[]): HelpPanelData => ({
 surface: normalizeCommands(names.map(plainCommand)),
 settings: [],
 botId: '1',
 botName: 'Ayako Fleet',
 degraded: false,
});

export const settingsOnlyData = (): HelpPanelData => ({
 ...fleetData(Array.from({ length: 10 }, (_, index) => `extra-${index}`)),
 settings: ['welcome', 'goodbye'].map((name) => ({
  category: SettingsCategory.Utility,
  name,
  description: `Configure ${name}`,
  fullName: settingsFullName(SettingsCategory.Utility, name),
 })),
});

export const baseAppId = '650691698409734151';

const fixtureEmote = (name: string) => ({ id: '1', name, animated: false });

const fixtureEmotes = {
 get: fixtureEmote,
 prev: fixtureEmote('prev'),
 next: fixtureEmote('next'),
} as never;

interface StubCall {
 name: string;
 args: unknown[];
}

export const stubPlugin = (data?: HelpPanelData) => {
 const calls: StubCall[] = [];
 const errors: unknown[] = [];
 const record =
  (name: string) =>
  async (...args: unknown[]) => {
   calls.push({ name, args });
  };
 const plugin = new HelpPlugin({
  plugins: [],
  cache: { on: () => undefined, scheduleDb: undefined },
  emojis: { for: () => fixtureEmotes },
  getLocale: async () => 'en-GB',
  getBaseAPI: () => ({
   botId: baseAppId,
   interactions: {
    defer: record('defer'),
    deferMessageUpdate: record('deferUpdate'),
    reply: record('reply'),
    updateMessage: record('update'),
    createModal: record('modal'),
   },
   webhooks: { editMessage: record('edit') },
  }),
 } as unknown as Client);

 plugin.nonFatalError = (error) => {
  errors.push(error);
 };
 plugin.getInteractionAPI = async () =>
  ({ botId: baseAppId, applicationCommands: { getGlobalCommands: async () => [] } }) as never;

 if (data) plugin.help.read = async () => data;

 return { plugin, calls, errors };
};

type CommandRead = APIApplicationCommand[] | Sentinel;

export const readWith = async (guild: CommandRead, global: CommandRead) => {
 const { plugin, errors } = stubPlugin();

 plugin.getInteractionAPI = async () =>
  ({
   botId: baseAppId,
   applications: { getCurrent: async () => ({ name: 'Ayako' }) },
   applicationCommands: {
    getGuildCommands: async () => guild,
    getGlobalCommands: async () => global,
   },
  }) as never;

 const data = await plugin.help.read({
  id: '1',
  application_id: baseAppId,
  token: 't',
  type: 2,
  guild_id: '9',
 } as never);

 return { data, errors };
};

export const guildBotData = async (): Promise<HelpPanelData> =>
 (await readWith(v2GuildCommands(), mainBotCommands())).data;

export const fixtureContext = async (
 data: HelpPanelData,
 session: SessionEntry = blankSession,
): Promise<ViewContext> => {
 const { plugin } = stubPlugin(data);

 return {
  data,
  catalog: buildCatalog(data),
  emotes: fixtureEmotes,
  mention: (name) => `</${name}:1>`,
  plugin,
  session,
  sessionId: 's1',
  t: await plugin.t('en-GB'),
 };
};

export interface FixtureNode {
 type: number;
 content?: string;
 custom_id?: string;
 label?: string;
 url?: string;
 placeholder?: string;
 components?: FixtureNode[];
 accessory?: FixtureNode;
 options?: { label: string; value: string; description?: string; default?: boolean }[];
}

const walk = (node: FixtureNode): FixtureNode[] => [
 node,
 ...(node.components ?? []).flatMap(walk),
 ...(node.accessory ? walk(node.accessory) : []),
];

export const nodesOf = (container: { toJSON(): unknown }): FixtureNode[] =>
 walk(container.toJSON() as FixtureNode);

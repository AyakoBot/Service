import { SettingsCategory } from '../../../Classes/abstracts/Plugin.js';
import { EmoteName } from '../../../Classes/EmoteName.js';
import { ACTIONS_COMMAND_PREFIX, interactions } from '../../rp/Constants/interactions.js';

import { HelpCommand } from './Commands.js';

export enum HelpTopic {
 Moderation = 'moderation',
 Info = 'info',
 Roles = 'roles',
 Leveling = 'leveling',
 Economy = 'economy',
 Fun = 'fun',
 Channels = 'channels',
 Utility = 'utility',
 Vote = 'vote',
 Other = 'other',
}

export const rpActionsName = 'actions';

const rpVerbs = new Set(interactions.map((verb) => verb.name));

export const isRpActionsGroup = (name: string): boolean => name.startsWith(ACTIONS_COMMAND_PREFIX);

export const isRpActionCommand = (name: string): boolean =>
 isRpActionsGroup(name) || rpVerbs.has(name);

const commandTopics: Record<string, HelpTopic> = {
 mod: HelpTopic.Moderation,
 invites: HelpTopic.Moderation,
 appeal: HelpTopic.Moderation,
 'confession-bans': HelpTopic.Moderation,
 'Message History': HelpTopic.Moderation,
 info: HelpTopic.Info,
 user: HelpTopic.Info,
 server: HelpTopic.Info,
 membercount: HelpTopic.Info,
 ping: HelpTopic.Info,
 [HelpCommand.Plugins]: HelpTopic.Info,
 'View Raw': HelpTopic.Info,
 roles: HelpTopic.Roles,
 'self-roles': HelpTopic.Roles,
 'custom-role': HelpTopic.Roles,
 boosts: HelpTopic.Roles,
 rank: HelpTopic.Leveling,
 leaderboard: HelpTopic.Leveling,
 balance: HelpTopic.Economy,
 pay: HelpTopic.Economy,
 baltop: HelpTopic.Economy,
 shop: HelpTopic.Economy,
 economy: HelpTopic.Economy,
 rp: HelpTopic.Fun,
 images: HelpTopic.Fun,
 confess: HelpTopic.Fun,
 suggest: HelpTopic.Fun,
 giveaway: HelpTopic.Fun,
 event: HelpTopic.Fun,
 vc: HelpTopic.Channels,
 ticket: HelpTopic.Channels,
 tag: HelpTopic.Channels,
 'Open Ticket': HelpTopic.Channels,
 afk: HelpTopic.Utility,
 reminder: HelpTopic.Utility,
 emojis: HelpTopic.Utility,
 stickers: HelpTopic.Utility,
 'embed-builder': HelpTopic.Utility,
 'component-builder': HelpTopic.Utility,
 stp: HelpTopic.Utility,
 'Stick Message': HelpTopic.Utility,
 'Save GIF to welcome': HelpTopic.Utility,
 'Save GIF to goodbye': HelpTopic.Utility,
 vote: HelpTopic.Vote,
};

const settingsTopics: Record<SettingsCategory, HelpTopic> = {
 [SettingsCategory.Moderation]: HelpTopic.Moderation,
 [SettingsCategory.Automation]: HelpTopic.Moderation,
 [SettingsCategory.Logging]: HelpTopic.Moderation,
 [SettingsCategory.Info]: HelpTopic.Info,
 [SettingsCategory.Roles]: HelpTopic.Roles,
 [SettingsCategory.Nitro]: HelpTopic.Roles,
 [SettingsCategory.Leveling]: HelpTopic.Leveling,
 [SettingsCategory.Shop]: HelpTopic.Economy,
 [SettingsCategory.Fun]: HelpTopic.Fun,
 [SettingsCategory.Channels]: HelpTopic.Channels,
 [SettingsCategory.Utility]: HelpTopic.Utility,
 [SettingsCategory.Vote]: HelpTopic.Vote,
};

export const topicIcon: Record<HelpTopic, EmoteName> = {
 [HelpTopic.Moderation]: EmoteName.Hammer,
 [HelpTopic.Info]: EmoteName.Info,
 [HelpTopic.Roles]: EmoteName.Role,
 [HelpTopic.Leveling]: EmoteName.Xp,
 [HelpTopic.Economy]: EmoteName.Coin,
 [HelpTopic.Fun]: EmoteName.Emoji,
 [HelpTopic.Channels]: EmoteName.ChannelText,
 [HelpTopic.Utility]: EmoteName.Tools,
 [HelpTopic.Vote]: EmoteName.Vote,
 [HelpTopic.Other]: EmoteName.Question,
};

export const topicOfCommand = (name: string): HelpTopic => {
 if (isRpActionCommand(name)) return HelpTopic.Fun;

 return Object.hasOwn(commandTopics, name) ? commandTopics[name]! : HelpTopic.Other;
};

export const topicOfSettings = (category: string): HelpTopic | null =>
 Object.hasOwn(settingsTopics, category) ? settingsTopics[category as SettingsCategory] : null;

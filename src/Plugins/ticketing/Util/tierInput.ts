import { TicketType, type TicketSetting } from '@ayako/database';
import { ChannelType } from 'discord-api-types/v10';

import { TierErrors } from '../Classes/Enums.js';
import type { TierInput } from '../Classes/TicketTierEntry.js';
import type TicketPlugin from '../Plugin.js';
import type { TicketTranslator } from '../Plugin.js';

export interface RawTierInput {
 name: string;
 claimRoles: string[];
 category: string | null;
 channel: string | null;
 reminderSeconds: number;
}

const nameMax = 80;
const claimRoleMax = 25;
const threadTypes = [TicketType.Thread, TicketType.dmToThread];
const threadHosts: ChannelType[] = [ChannelType.GuildText, ChannelType.GuildForum];
const categories: ChannelType[] = [ChannelType.GuildCategory];

export const usesThreads = (settings: TicketSetting): boolean =>
 threadTypes.includes(settings.type);

const tierErrorTexts: Partial<Record<TierErrors, (t: TicketTranslator) => string>> = {
 [TierErrors.forumTagBudget]: (t) => t.tierEditor.errors.forumTagBudget(),
 [TierErrors.notFound]: (t) => t.tierEditor.errors.notFound(),
 [TierErrors.nameRequired]: (t) => t.tierEditor.errors.nameRequired(),
 [TierErrors.nameTooLong]: (t) => t.tierEditor.errors.nameTooLong(),
 [TierErrors.invalidPlacement]: (t) => t.tierEditor.errors.invalidPlacement(),
 [TierErrors.invalidRoles]: (t) => t.tierEditor.errors.invalidRoles(),
 [TierErrors.invalidReminder]: (t) => t.tierEditor.errors.invalidReminder(),
};

export const tierErrorText = (t: TicketTranslator, message: string): string | null =>
 tierErrorTexts[message as TierErrors]?.(t) ?? null;

export const translateTierError = function (
 this: TicketPlugin,
 t: TicketTranslator,
 error: Error,
): string {
 const text = tierErrorText(t, error.message);
 if (text !== null) return text;

 this.nonFatalError(error, 'tierSave');
 return t.tierEditor.errors.saveFailed();
};

const isGuildChannel = async function (
 this: TicketPlugin,
 guildId: string,
 channelId: string,
 types: ChannelType[],
): Promise<boolean> {
 const channel = await this.client.cache.channels.get(channelId);
 return !!channel && channel.guild_id === guildId && types.includes(channel.type);
};

const placementFits = async function (
 this: TicketPlugin,
 guildId: string,
 settings: TicketSetting,
 raw: RawTierInput,
): Promise<boolean> {
 const threads = usesThreads(settings);
 const [used, unused] = threads ? [raw.channel, raw.category] : [raw.category, raw.channel];
 if (unused) return false;

 return !used || isGuildChannel.call(this, guildId, used, threads ? threadHosts : categories);
};

const rolesFit = async function (
 this: TicketPlugin,
 guildId: string,
 ids: string[],
): Promise<boolean> {
 if (ids.length > claimRoleMax) return false;
 if (!ids.length) return true;

 const known = new Set((await this.client.cache.roles.getAll(guildId)).map((role) => role.id));
 return ids.every((id) => id !== guildId && known.has(id));
};

export const checkTierFields = (raw: RawTierInput): TierInput | TierErrors => {
 const name = raw.name.trim();
 if (!name) return TierErrors.nameRequired;
 if (name.length > nameMax) return TierErrors.nameTooLong;
 if (!Number.isSafeInteger(raw.reminderSeconds) || raw.reminderSeconds < 0) {
  return TierErrors.invalidReminder;
 }

 return {
  name,
  claimRoles: raw.claimRoles,
  category: raw.category,
  channel: raw.channel,
  reminderSeconds: raw.reminderSeconds,
 };
};

export const checkTierInput = async function (
 this: TicketPlugin,
 guildId: string,
 settings: TicketSetting,
 raw: RawTierInput,
): Promise<TierInput | TierErrors> {
 const fields = checkTierFields(raw);
 if (typeof fields === 'string') return fields;
 if (!(await rolesFit.call(this, guildId, raw.claimRoles))) return TierErrors.invalidRoles;
 if (!(await placementFits.call(this, guildId, settings, raw))) return TierErrors.invalidPlacement;

 return fields;
};

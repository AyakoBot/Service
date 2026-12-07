import { encrypt } from '@ayako/utility';

import {
 BotProfilePart,
 createBotProfileImageTransform,
 createBotProfileVirtual,
 createPresenceEmojiTransform,
} from '../../../Util/botProfile.js';
import { createBotTokenTransform } from '../../../Util/botTokenTransform.js';
import type { FieldTransform } from '../../settings/SettingsSchema.js';
import type RPPlugin from '../Plugin.js';

const lang = (plugin: unknown) => (plugin as RPPlugin).t(undefined);

export const storedCipher = async function (
 this: RPPlugin,
 guildId: string,
): Promise<string | null> {
 if (!guildId) return null;

 const row = await this.client.db.client.rPSetting.findFirst({
  where: { guild: guildId },
  select: { botToken: true },
 });
 return row?.botToken ?? null;
};

const tokenTransform = createBotTokenTransform(
 async (plugin) => {
  const t = await lang(plugin);
  return { invalid: t.botToken.invalid, keyMissing: t.botToken.keyMissing };
 },
 (plugin) => (plugin as RPPlugin).reconcileSatellites(),
);

export const rpBotTokenTransform: FieldTransform = async (value, ctx) => {
 const result = await tokenTransform(value, ctx);
 if (!('value' in result)) return result;

 const plugin = ctx.plugin as RPPlugin;
 const row = await plugin.client.db.client.rPSetting.findFirst({
  where: { guild: ctx.guildId },
  select: { active: true },
 });
 if (!row?.active) return result;

 await plugin.installer.uninstall(ctx.guildId);
 await plugin.installer.install(ctx.guildId, String(result.value));
 return result;
};

export const rpSecretTransform: FieldTransform = async (value, ctx) => {
 const t = await lang(ctx.plugin);
 if (typeof value !== 'string' || !value.trim()) return { error: t.botSecret.invalid() };

 try {
  return { value: encrypt(value.trim()) };
 } catch (error) {
  (ctx.plugin as RPPlugin).nonFatalError(error as Error, 'rpSecretTransform encrypt');
  return { error: t.botToken.keyMissing() };
 }
};

export const rpProfileVirtual = (part: BotProfilePart) =>
 createBotProfileVirtual<{ guild: string; botToken: string | null }>(part, async (plugin) =>
  (await lang(plugin)).settings.profileWriteFailed(),
 );

export const rpProfileImageTransform = createBotProfileImageTransform(async (plugin) =>
 (await lang(plugin)).base.errors.notDiscordCdn(),
);

export const rpPresenceEmojiTransform = createPresenceEmojiTransform(
 async (plugin, _guildId, name) => (await lang(plugin)).settings.presenceEmojiNotFound({ name }),
);

export { BotProfilePart };

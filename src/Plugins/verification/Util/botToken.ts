import {
 BotProfilePart,
 createBotProfileImageTransform,
 createBotProfileVirtual,
 createPresenceEmojiTransform,
} from '../../../Util/botProfile.js';
import { createBotTokenTransform } from '../../../Util/botTokenTransform.js';
import type VerificationPlugin from '../Plugin.js';

const lang = (plugin: unknown) => (plugin as VerificationPlugin).t(undefined);

export const verificationBotTokenTransform = createBotTokenTransform(
 async (plugin) => {
  const t = await lang(plugin);
  return { invalid: t.botToken.invalid, keyMissing: t.botToken.keyMissing };
 },
 (plugin) => (plugin as VerificationPlugin).reconcileSatellites(),
);

export const verificationProfileVirtual = (part: BotProfilePart) =>
 createBotProfileVirtual<{ guild: string; botToken: string | null }>(part, async (plugin) =>
  (await lang(plugin)).settings.profileWriteFailed(),
 );

export const verificationProfileImageTransform = createBotProfileImageTransform(async (plugin) =>
 (await lang(plugin)).base.errors.notDiscordCdn(),
);

export const verificationPresenceEmojiTransform = createPresenceEmojiTransform(
 async (plugin, _guildId, name) =>
  (await lang(plugin)).settings.presenceEmojiNotFound({ name }),
);

export { BotProfilePart };

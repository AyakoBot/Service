import {
 BotProfilePart,
 createBotProfileImageTransform,
 createBotProfileVirtual,
 createPresenceEmojiTransform,
} from '../../../Util/botProfile.js';
import { createBotTokenTransform } from '../../../Util/botTokenTransform.js';
import type SuggestionsPlugin from '../Plugin.js';

const lang = (plugin: unknown) => (plugin as SuggestionsPlugin).t(undefined);

export const suggestionBotTokenTransform = createBotTokenTransform(
 async (plugin) => {
  const t = await lang(plugin);
  return { invalid: t.botToken.invalid, keyMissing: t.botToken.keyMissing };
 },
 (plugin) => (plugin as SuggestionsPlugin).reconcileSatellites(),
);

export const suggestionProfileVirtual = (part: BotProfilePart) =>
 createBotProfileVirtual<{ guild: string; botToken: string | null }>(part, async (plugin) =>
  (await lang(plugin)).settings.profileWriteFailed(),
 );

export const suggestionProfileImageTransform = createBotProfileImageTransform(async (plugin) =>
 (await lang(plugin)).base.errors.notDiscordCdn(),
);

export const suggestionPresenceEmojiTransform = createPresenceEmojiTransform(
 async (plugin, _guildId, name) =>
  (await lang(plugin)).settings.presenceEmojiNotFound({ name }),
);

export { BotProfilePart };

import type {
 APIChatInputApplicationCommandInteraction,
 APIMessageComponentInteraction,
 APIModalSubmitInteraction,
} from 'discord-api-types/v10';

import ephemeralNote from '../../../Util/ephemeralNote.js';
import Suggestion from '../Classes/Suggestion.js';
import type SuggestionsPlugin from '../Plugin.js';

type Translator = Awaited<ReturnType<SuggestionsPlugin['t']>>;

export interface SuggestionContext {
 t: Translator;
 suggestion: Suggestion;
}

export const getContext = async function (
 this: SuggestionsPlugin,
 cmd: APIMessageComponentInteraction | APIModalSubmitInteraction,
): Promise<SuggestionContext | null> {
 const guildId = cmd.guild_id;
 const messageId = cmd.message?.id;
 if (!guildId || !cmd.member || !messageId) return null;

 const t = await this.t(guildId);

 const settings = await this.client.db.client.suggestionSetting.findFirst({
  where: { guild: guildId, active: true },
 });
 if (!settings) {
  ephemeralNote.call(this, cmd, t.errors.notEnabled());
  return null;
 }

 return { t, suggestion: new Suggestion(this, messageId, settings) };
};

export const showError = function (
 this: SuggestionsPlugin,
 cmd:
  | APIChatInputApplicationCommandInteraction
  | APIMessageComponentInteraction
  | APIModalSubmitInteraction,
 t: Translator,
 error: Error,
) {
 if (Object.keys(t.errors).includes(error.message)) {
  ephemeralNote.call(this, cmd, t.errors[error.message as keyof typeof t.errors]());
  return;
 }

 this.nonFatalError(error, 'suggestionError');
 ephemeralNote.call(this, cmd, t.base.errors.unknownError());
};

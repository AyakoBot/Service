import type { APIChatInputApplicationCommandInteraction } from 'discord-api-types/v10';

import Suggestion from '../../Classes/Suggestion.js';
import type SuggestionsPlugin from '../../Plugin.js';
import { showError } from '../../Util/context.js';

export default async function (
 this: SuggestionsPlugin,
 cmd: APIChatInputApplicationCommandInteraction,
) {
 const guildId = cmd.guild_id;
 if (!guildId) return;

 const t = await this.t(guildId);

 try {
  await Suggestion.post(this, cmd);
 } catch (error) {
  showError.call(this, cmd, t, error as Error);
 }
}

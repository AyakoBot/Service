import type { ContainerBuilder } from '@discordjs/builders';
import { compareTwoStrings } from 'string-similarity';
import type {
 APIApplicationCommandAutocompleteInteraction,
 APIApplicationCommandInteractionDataStringOption,
 APIChatInputApplicationCommandInteraction,
} from 'discord-api-types/v10';
import { ApplicationCommandOptionType } from 'discord-api-types/v10';

import { findFocusedString } from '../../../../Util/interactionOptions.js';
import { RespondMode } from '../../../../Util/respondMode.js';
import { HelpCommand, HelpOption } from '../../Classes/Commands.js';
import { blankSession, type SessionEntry } from '../../Classes/HelpSession.js';
import { contextFor } from '../../Util/context.js';
import { resolvedPage } from '../../Util/pageFor.js';
import { deferredPanel } from '../../Util/render.js';
import { panelOf } from '../../Views/index.js';
import type HelpPlugin from '../../Plugin.js';

const choiceLimit = 25;
const labelLimit = 100;

const stringOption = (cmd: APIChatInputApplicationCommandInteraction, name: string): string => {
 const option = cmd.data.options?.find(
  (entry) => entry.name === name && entry.type === ApplicationCommandOptionType.String,
 );

 return option ? (option as APIApplicationCommandInteractionDataStringOption).value : '';
};

const ranked = (leaves: string[], query: string): string[] => {
 const lowered = query.toLowerCase();
 if (!lowered) return leaves.slice(0, choiceLimit);

 return leaves
  .map((leaf) => ({ leaf, score: compareTwoStrings(leaf.toLowerCase(), lowered) }))
  .filter((entry) => entry.score > 0.2 || entry.leaf.toLowerCase().includes(lowered))
  .sort((left, right) => right.score - left.score)
  .slice(0, choiceLimit)
  .map((entry) => entry.leaf);
};

export const autocomplete = async function (
 this: HelpPlugin,
 cmd: APIApplicationCommandAutocompleteInteraction,
) {
 if (cmd.data.name !== HelpCommand.Help) return;

 const api = await this.getInteractionAPI(cmd);
 const query = findFocusedString(cmd.data.options);
 const data = await this.help.read(cmd);
 const choices = ranked(data.surface.leaves, query).map((leaf) => ({
  name: leaf.slice(0, labelLimit),
  value: leaf,
 }));

 await api.interactions.createAutocompleteResponse(
  cmd.id,
  cmd.token,
  { choices },
  { origin: this.name, reason: 'Help command autocomplete' },
 );
};

const helpPanel = async function (
 this: HelpPlugin,
 cmd: APIChatInputApplicationCommandInteraction,
): Promise<ContainerBuilder[]> {
 const sessionId = this.sessions.create(blankSession);
 const ctx = await contextFor.call(this, cmd, sessionId, blankSession);
 const session: SessionEntry = {
  ...blankSession,
  ...resolvedPage(ctx, stringOption(cmd, HelpOption.Command)),
 };
 this.sessions.update(sessionId, session);

 return [panelOf({ ...ctx, session })];
};

export default function (
 this: HelpPlugin,
 cmd: APIChatInputApplicationCommandInteraction,
): Promise<void> {
 return deferredPanel.call(this, cmd, true, RespondMode.Reply, () => helpPanel.call(this, cmd));
}

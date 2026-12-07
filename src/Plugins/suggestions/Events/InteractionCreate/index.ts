import {
 ApplicationCommandType,
 ComponentType,
 InteractionType,
 type APIApplicationCommandInteraction,
 type APIChatInputApplicationCommandInteraction,
 type APIMessageComponentInteraction,
 type APIModalSubmitInteraction,
 type GatewayDispatchEvents,
} from 'discord-api-types/v10';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import { commandName, SuggestionsRoute } from '../../Classes/Routes.js';
import type Suggestion from '../../Classes/Suggestion.js';
import type SuggestionsPlugin from '../../Plugin.js';
import { getContext, showError } from '../../Util/context.js';

import suggest from './suggest.js';

export default async function (
 this: SuggestionsPlugin,
 cmd: ExtractPayload<GatewayDispatchEvents.InteractionCreate>,
) {
 switch (cmd.type) {
  case InteractionType.ApplicationCommand:
   command.call(this, cmd);
   break;
  case InteractionType.MessageComponent:
   component.call(this, cmd);
   break;
  case InteractionType.ModalSubmit:
   modal.call(this, cmd);
   break;
  default:
   break;
 }
}

const command = async function (this: SuggestionsPlugin, cmd: APIApplicationCommandInteraction) {
 if (cmd.data.type !== ApplicationCommandType.ChatInput) return;
 const chat = cmd as APIChatInputApplicationCommandInteraction;
 if (chat.data.name !== commandName) return;

 suggest.call(this, chat);
};

const run = async function (
 this: SuggestionsPlugin,
 cmd: APIMessageComponentInteraction | APIModalSubmitInteraction,
 op: (suggestion: Suggestion) => Promise<unknown>,
) {
 const ctx = await getContext.call(this, cmd);
 if (!ctx) return;

 try {
  await op(ctx.suggestion);
 } catch (error) {
  showError.call(this, cmd, ctx.t, error as Error);
 }
};

const component = async function (this: SuggestionsPlugin, cmd: APIMessageComponentInteraction) {
 if (cmd.data.component_type !== ComponentType.Button) return;
 const [route] = cmd.data.custom_id.split('_');

 switch (route) {
  case SuggestionsRoute.Up:
   run.call(this, cmd, (s) => s.vote(cmd, true));
   break;
  case SuggestionsRoute.Down:
   run.call(this, cmd, (s) => s.vote(cmd, false));
   break;
  case SuggestionsRoute.View:
   run.call(this, cmd, (s) => s.showVotes(cmd));
   break;
  case SuggestionsRoute.Accept:
   run.call(this, cmd, (s) => s.openVerdictModal(cmd, true));
   break;
  case SuggestionsRoute.Reject:
   run.call(this, cmd, (s) => s.openVerdictModal(cmd, false));
   break;
  case SuggestionsRoute.Ban:
   run.call(this, cmd, (s) => s.banAuthor(cmd));
   break;
  case SuggestionsRoute.Delete:
   run.call(this, cmd, (s) => s.remove(cmd));
   break;
  default:
   break;
 }
};

const modal = async function (this: SuggestionsPlugin, cmd: APIModalSubmitInteraction) {
 const [route] = cmd.data.custom_id.split('_');

 switch (route) {
  case SuggestionsRoute.AcceptModal:
   run.call(this, cmd, (s) => s.accept(cmd));
   break;
  case SuggestionsRoute.RejectModal:
   run.call(this, cmd, (s) => s.deny(cmd));
   break;
  default:
   break;
 }
};

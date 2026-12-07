import {
 ApplicationCommandType,
 ComponentType,
 InteractionType,
 type APIApplicationCommandInteraction,
 type APIChatInputApplicationCommandInteraction,
 type APIMessageComponentInteraction,
 type APIMessageComponentSelectMenuInteraction,
 type GatewayDispatchEvents,
} from 'discord-api-types/v10';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import ephemeralNote from '../../../../Util/ephemeralNote.js';
import { getSubcommand, getUserOption } from '../../../../Util/interactionOptions.js';
import Block from '../../Classes/Block.js';
import { GLOBAL_TARGET } from '../../Classes/DBBlock.js';
import { commandName, RPOption, RPRoute, RPSub } from '../../Classes/Routes.js';
import RPManager from '../../Classes/RPManager.js';
import { ACTIONS_COMMAND_PREFIX, interactions } from '../../Constants/interactions.js';
import type RPPlugin from '../../Plugin.js';

type Translator = Awaited<ReturnType<RPPlugin['t']>>;

const actionNames = new Set(interactions.map((c) => c.name));

export default async function (
 this: RPPlugin,
 cmd: ExtractPayload<GatewayDispatchEvents.InteractionCreate>,
) {
 switch (cmd.type) {
  case InteractionType.ApplicationCommand:
   command.call(this, cmd);
   break;
  case InteractionType.MessageComponent:
   if (cmd.data.component_type === ComponentType.Button) button.call(this, cmd);
   else if (cmd.data.component_type === ComponentType.StringSelect) select.call(this, cmd);
   break;
  default:
   break;
 }
}

const showError = function (
 this: RPPlugin,
 cmd: APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction,
 t: Translator,
 error: Error,
) {
 if (Object.keys(t.errors).includes(error.message)) {
  ephemeralNote.call(this, cmd, t.errors[error.message as keyof typeof t.errors]());
  return;
 }

 this.nonFatalError(error, 'rpError');
 ephemeralNote.call(this, cmd, t.base.errors.unknownError());
};

const runManager = async function (
 this: RPPlugin,
 cmd: APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction,
 op: (manager: RPManager) => Promise<unknown>,
) {
 const guildId = cmd.guild_id;
 const t = await this.t(guildId ?? null);

 if (!guildId) {
  ephemeralNote.call(this, cmd, t.errors.manageGuildRequired());
  return;
 }

 try {
  await op(new RPManager(this, guildId));
 } catch (error) {
  showError.call(this, cmd, t, error as Error);
 }
};

const runBlock = async function (
 this: RPPlugin,
 cmd: APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction,
 targetId: string,
 op: (block: Block) => Promise<unknown>,
) {
 const userId = cmd.member?.user.id ?? cmd.user?.id ?? '';
 const t = await this.t(cmd.guild_id ?? null);

 try {
  await op(new Block(this, userId, targetId));
 } catch (error) {
  showError.call(this, cmd, t, error as Error);
 }
};

const command = async function (this: RPPlugin, cmd: APIApplicationCommandInteraction) {
 if (cmd.data.type !== ApplicationCommandType.ChatInput) return;
 const chat = cmd as APIChatInputApplicationCommandInteraction;

 const { name } = chat.data;

 if (name === commandName) {
  rpCommand.call(this, chat);
  return;
 }

 if (name.startsWith(ACTIONS_COMMAND_PREFIX)) {
  if (chat.guild_id) {
   const t = await this.t(chat.guild_id);
   ephemeralNote.call(this, chat, t.errors.useDefaultRP());
   return;
  }
  await this.engine.handleCommand(chat);
  return;
 }

 if (actionNames.has(name)) await this.engine.handleCommand(chat);
};

const rpCommand = async function (this: RPPlugin, chat: APIChatInputApplicationCommandInteraction) {
 const sub = getSubcommand(chat);
 if (!sub) return;

 switch (sub.name as RPSub) {
  case RPSub.Manager:
   runManager.call(this, chat, (manager) => manager.show(chat));
   break;
  case RPSub.Blocked:
   Block.blocked(this, chat);
   break;
  case RPSub.Block:
   runBlock.call(this, chat, getUserOption(sub, RPOption.User) ?? GLOBAL_TARGET, (block) =>
    block.block(chat),
   );
   break;
  case RPSub.Unblock:
   runBlock.call(this, chat, getUserOption(sub, RPOption.User) ?? '', (block) =>
    block.unblock(chat),
   );
   break;
  default:
   break;
 }
};

const button = async function (this: RPPlugin, cmd: APIMessageComponentInteraction) {
 const [route, ...args] = cmd.data.custom_id.split('_');

 switch (route) {
  case RPRoute.React:
   this.engine.handleReact(cmd, args[0], args.slice(1));
   break;
  case RPRoute.More:
   this.engine.handleMore(cmd, args);
   break;
  case RPRoute.Toggle:
   runManager.call(this, cmd, (manager) => manager.toggle(cmd));
   break;
  case RPRoute.Sync:
   runManager.call(this, cmd, (manager) => manager.sync(cmd));
   break;
  case RPRoute.Unblock:
   runBlock.call(this, cmd, args[0] ?? '', (block) => block.unblock(cmd));
   break;
  default:
   break;
 }
};

const select = async function (this: RPPlugin, cmd: APIMessageComponentInteraction) {
 if (cmd.data.component_type !== ComponentType.StringSelect) return;
 const [route, ...args] = cmd.data.custom_id.split('_');

 switch (route) {
  case RPRoute.ReactSelect:
   this.engine.handleReact(cmd, cmd.data.values[0], args);
   break;
  case RPRoute.Pick:
   this.engine.handlePick(cmd, cmd.data.values[0]);
   break;
  case RPRoute.Block:
   runBlock.call(this, cmd, args[1] ?? GLOBAL_TARGET, (block) =>
    block.toggleCommands(cmd as APIMessageComponentSelectMenuInteraction),
   );
   break;
  default:
   break;
 }
};

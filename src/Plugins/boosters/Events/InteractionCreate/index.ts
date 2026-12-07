import { TierBasis } from '@ayako/database';
import type { GatewayDispatchEvents } from '@discordjs/core';
import {
 ApplicationCommandType,
 InteractionType,
 MessageFlags,
 type APIChatInputApplicationCommandInteraction,
 type APIMessageComponentInteraction,
 type APIModalSubmitInteraction,
} from 'discord-api-types/v10';

import type { ExtractPayload } from '../../../../Types/gateway.js';
import { RespondMode } from '../../../../Util/respondMode.js';
import { BoostersCommand, BoostersSubcommand } from '../../Classes/Commands.js';
import { BoostersRoute } from '../../Classes/Routes.js';
import type BoostersPlugin from '../../Plugin.js';

import { basisArg, leaderboard, rank } from './leaderboard.js';
import * as tiers from './tiers.js';

const component = async function (this: BoostersPlugin, cmd: APIMessageComponentInteraction) {
 const [route, ...args] = cmd.data.custom_id.split('_');

 switch (route) {
  case BoostersRoute.Tiers:
   await tiers.list.call(this, cmd, args, RespondMode.Reply);
   break;
  case BoostersRoute.TierBack:
   await tiers.list.call(this, cmd, args, RespondMode.Update);
   break;
  case BoostersRoute.TierEdit:
   await tiers.show.call(this, cmd, args);
   break;
  case BoostersRoute.TierAdd:
   await tiers.add.call(this, cmd, args);
   break;
  case BoostersRoute.TierPreset:
   await tiers.preset.call(this, cmd, args);
   break;
  case BoostersRoute.TierDelete:
   await tiers.del.call(this, cmd, args);
   break;
  case BoostersRoute.TierRoles:
   await tiers.roles.call(this, cmd, args);
   break;
  case BoostersRoute.TierDays:
   await tiers.days.call(this, cmd, args);
   break;
  case BoostersRoute.TierBasis:
   await tiers.basis.call(this, cmd, args);
   break;
  case BoostersRoute.TierLifetime:
   await tiers.lifetime.call(this, cmd, args);
   break;
  case BoostersRoute.Leaderboard:
   await leaderboard.call(this, cmd, TierBasis.total, RespondMode.Reply, true);
   break;
  case BoostersRoute.LeaderboardView:
   await leaderboard.call(
    this,
    cmd,
    basisArg(args[0]),
    (cmd.message.flags ?? 0) & MessageFlags.Ephemeral ? RespondMode.Update : RespondMode.Reply,
    true,
   );
   break;
  default:
   break;
 }
};

const modal = async function (this: BoostersPlugin, cmd: APIModalSubmitInteraction) {
 const [route, ...args] = cmd.data.custom_id.split('_');

 switch (route) {
  case BoostersRoute.TierDaysSave:
   await tiers.daysSave.call(this, cmd, args);
   break;
  default:
   break;
 }
};

const command = async function (
 this: BoostersPlugin,
 cmd: APIChatInputApplicationCommandInteraction,
) {
 if (cmd.data.name !== BoostersCommand.Boosts) return;

 switch (cmd.data.options?.[0]?.name) {
  case BoostersSubcommand.Leaderboard:
   await leaderboard.call(this, cmd, TierBasis.total, RespondMode.Reply, false);
   break;
  case BoostersSubcommand.Rank:
   await rank.call(this, cmd);
   break;
  default:
   break;
 }
};

export default async function (
 this: BoostersPlugin,
 cmd: ExtractPayload<GatewayDispatchEvents.InteractionCreate>,
): Promise<void> {
 switch (cmd.type) {
  case InteractionType.MessageComponent:
   await component.call(this, cmd as APIMessageComponentInteraction);
   break;
  case InteractionType.ModalSubmit:
   await modal.call(this, cmd as APIModalSubmitInteraction);
   break;
  case InteractionType.ApplicationCommand:
   if (cmd.data.type !== ApplicationCommandType.ChatInput) return;
   await command.call(this, cmd as APIChatInputApplicationCommandInteraction);
   break;
  default:
   break;
 }
}

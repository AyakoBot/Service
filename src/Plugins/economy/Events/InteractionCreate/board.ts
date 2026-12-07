import type { APIChatInputApplicationCommandInteraction } from 'discord-api-types/v10';

import type EconomyPlugin from '../../Plugin.js';
import ephemeralNote from '../../Util/respond.js';

import { leaderboard } from './admin.js';

export default async function (this: EconomyPlugin, cmd: APIChatInputApplicationCommandInteraction) {
 const guildId = cmd.guild_id!;
 const t = await this.t(guildId);
 const settings = await this.bank.settings(guildId);

 if (!settings.active) {
  ephemeralNote.call(this, cmd, t.errors.inactive());
  return;
 }
 if (!settings.leaderboardPublic) {
  ephemeralNote.call(this, cmd, t.board.private());
  return;
 }

 await leaderboard.call(this, cmd);
}

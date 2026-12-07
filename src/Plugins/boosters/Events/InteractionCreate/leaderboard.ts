import { TierBasis, type BoosterRole } from '@ayako/database';
import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 SeparatorBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import {
 ApplicationCommandOptionType,
 ButtonStyle,
 MessageFlags,
 type APIChatInputApplicationCommandInteraction,
 type APIMessageComponentInteraction,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../../Classes/abstracts/MessagePayload.js';
import { RespondMode } from '../../../../Util/respondMode.js';
import { buttonEmoji, textEmote } from '../../../settings/Util/settingsEmotes.js';
import { BoostersOption } from '../../Classes/Commands.js';
import { BoostersRoute } from '../../Classes/Routes.js';
import { origin } from '../../constants.js';
import type BoostersPlugin from '../../Plugin.js';
import type { BoostersTranslator } from '../../Plugin.js';
import { boardOf, graceFor } from '../../Util/board.js';
import {
 boostStats,
 tierDays,
 tierEligible,
 type BoardEntry,
 type BoostStats,
} from '../../Util/boostDays.js';
import { thresholdText, tierLabel } from '../../Util/thresholdText.js';

type BoardInteraction = APIChatInputApplicationCommandInteraction | APIMessageComponentInteraction;

const invokerId = (cmd: BoardInteraction): string => cmd.member?.user.id ?? cmd.user?.id ?? '';

const stamp = (ms: number): string => `<t:${Math.floor(ms / 1000)}:D>`;

export const basisArg = (value: string | undefined): TierBasis =>
 value === TierBasis.run ? TierBasis.run : TierBasis.total;

const otherBasis = (basis: TierBasis): TierBasis =>
 basis === TierBasis.run ? TierBasis.total : TierBasis.run;

const boardLine = (entry: BoardEntry, index: number, t: BoostersTranslator): string => {
 const vars = { position: String(index + 1), user: `<@${entry.userId}>`, days: String(entry.days) };

 return entry.since === null
  ? t.leaderboard.line(vars)
  : t.leaderboard.lineSince({ ...vars, since: stamp(entry.since) });
};

const emptyBoard = (basis: TierBasis, t: BoostersTranslator): string =>
 basis === TierBasis.run ? t.leaderboard.emptyRun() : t.leaderboard.empty();

export const leaderboard = async function (
 this: BoostersPlugin,
 cmd: BoardInteraction,
 basis: TierBasis,
 respond: RespondMode,
 ephemeral: boolean,
) {
 if (!cmd.guild_id) return;

 const t = await this.t(cmd.guild_id);
 const emotes = this.client.emojis.for(await this.getAPI(cmd.guild_id));

 const { top, own } = await boardOf.call(this, cmd.guild_id, basis, invokerId(cmd));

 const container = new ContainerBuilder();
 container.addTextDisplayComponents(
  new TextDisplayBuilder().setContent(
   `# ${textEmote(emotes.podium)} ${t.leaderboard.title()}\n${t.leaderboard.basis[basis]()}\n${
    top.length ? top.map((entry, index) => boardLine(entry, index, t)).join('\n') : emptyBoard(basis, t)
   }`,
  ),
 );
 container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
 container.addTextDisplayComponents(
  new TextDisplayBuilder().setContent(
   own === null
    ? t.leaderboard.notRanked()
    : t.leaderboard.yourPosition({
       position: String(own.position),
       days: String(own.days),
      }),
  ),
 );
 container.addActionRowComponents(
  new ActionRowBuilder<ButtonBuilder>().addComponents(
   new ButtonBuilder()
    .setStyle(ButtonStyle.Secondary)
    .setCustomId(this.getRoute(BoostersRoute.LeaderboardView, otherBasis(basis)))
    .setLabel(t.leaderboard.show[otherBasis(basis)]())
    .setEmoji(buttonEmoji(emotes.refresh)),
  ),
 );

 const payload = new MessagePayload(this.client, { origin, reason: 'Boost leaderboard' })
  .setComponents([container.toJSON()])
  .setAllowedMentionsUsers([]);

 if (respond === RespondMode.Update) {
  payload.setFlags(MessageFlags.IsComponentsV2).update(cmd as APIMessageComponentInteraction);
  return;
 }

 payload
  .setFlags(MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0))
  .reply(cmd);
};

const targetOf = (cmd: APIChatInputApplicationCommandInteraction): string => {
 const sub = cmd.data.options?.[0];
 const option =
  sub?.type === ApplicationCommandOptionType.Subcommand
   ? sub.options?.find((opt) => opt.name === BoostersOption.User)
   : undefined;

 return option?.type === ApplicationCommandOptionType.User ? option.value : invokerId(cmd);
};

const nextLine = (tiers: BoosterRole[], stats: BoostStats, t: BoostersTranslator): string => {
 const next = tiers
  .filter((tier) => tier.roles.length && !tierEligible(tier, stats))
  .map((tier) => ({ tier, left: Number(tier.days) - tierDays(tier, stats) }))
  .filter((entry) => entry.left > 0)
  .sort((a, b) => a.left - b.left)[0];

 return next
  ? t.rank.next({ tier: tierLabel(next.tier, t), left: thresholdText(next.left, t) })
  : t.rank.allReached();
};

export const rank = async function (
 this: BoostersPlugin,
 cmd: APIChatInputApplicationCommandInteraction,
) {
 if (!cmd.guild_id) return;

 const userId = targetOf(cmd);
 const t = await this.t(cmd.guild_id);
 const emotes = this.client.emojis.for(await this.getAPI(cmd.guild_id));
 const user = `<@${userId}>`;

 const [intervals, tiers, grace] = await Promise.all([
  this.ledger.intervals(cmd.guild_id, userId),
  this.client.db.client.boosterRole.findMany({ where: { guild: cmd.guild_id } }),
  graceFor.call(this, cmd.guild_id),
 ]);
 const stats = boostStats(intervals, Date.now(), grace);

 const lines = stats.boosted
  ? [
     t.rank.total({ total: thresholdText(stats.totalDays, t) }),
     stats.run
      ? t.rank.run({ run: thresholdText(stats.run.days, t), since: stamp(stats.run.start) })
      : t.rank.noRun(),
     t.rank.longest({ longest: thresholdText(stats.longestRunDays, t) }),
     nextLine(tiers, stats, t),
    ]
  : [t.rank.never({ user })];

 const container = new ContainerBuilder().addTextDisplayComponents(
  new TextDisplayBuilder().setContent(
   `# ${textEmote(emotes.boost)} ${t.rank.title({ user })}\n${lines.join('\n')}`,
  ),
 );

 new MessagePayload(this.client, { origin, reason: 'Boost rank' })
  .setComponents([container.toJSON()])
  .setAllowedMentionsUsers([])
  .setAllowedMentionsRoles([])
  .setFlags(MessageFlags.IsComponentsV2)
  .reply(cmd);
};

import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import { ButtonStyle } from 'discord-api-types/v10';

import constants from '../../../Classes/Constants.js';
import { fleetEntries, type FleetEntry } from '../Classes/FleetRegistry.js';
import { accentColor, codeCommand, fit, separator, type ViewContext } from '../Util/render.js';

export interface FleetCard {
 label: string;
 blurb: string;
 url: string;
}

const websiteUrl = 'https://ayakobot.com/';
const rowSize = 5;

type LiveEntry = FleetEntry & { appId: string };

const isLive = (entry: FleetEntry): entry is LiveEntry => entry.appId !== null;

const linkButton = (label: string, url: string): ButtonBuilder =>
 new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);

const linkRow = (buttons: ButtonBuilder[]): ActionRowBuilder<ButtonBuilder> =>
 new ActionRowBuilder<ButtonBuilder>().addComponents(...buttons);

const buttonRows = (bots: FleetCard[]): ActionRowBuilder<ButtonBuilder>[] =>
 Array.from({ length: Math.ceil(bots.length / rowSize) }, (_, index) =>
  linkRow(
   bots.slice(index * rowSize, (index + 1) * rowSize).map((bot) => linkButton(bot.label, bot.url)),
  ),
 );

const cardOf = (ctx: ViewContext, entry: LiveEntry): FleetCard => ({
 label: ctx.t.bots[entry.bot].label(),
 blurb: ctx.t.bots[entry.bot].blurb(),
 url: constants.standard.botAddUrl(entry.appId),
});

export const fleetPanel = (ctx: ViewContext, bots: FleetCard[]): ContainerBuilder => {
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    [
     `## ${ctx.t.fleet.title()}`,
     ctx.t.fleet.intro({ bot: ctx.data.botName }),
     `-# ${ctx.t.fleet.hint({ help: codeCommand('help') })}`,
    ].join('\n'),
   ),
  )
  .addSeparatorComponents(separator());

 if (bots.length) {
  container
   .addTextDisplayComponents(
    new TextDisplayBuilder().setContent(
     fit(bots.map((bot) => `**${bot.label}** ${bot.blurb}`).join('\n')),
    ),
   )
   .addActionRowComponents(...buttonRows(bots));
 }

 return container.addActionRowComponents(linkRow([linkButton(ctx.t.fleet.website(), websiteUrl)]));
};

const fleet = (ctx: ViewContext): ContainerBuilder =>
 fleetPanel(
  ctx,
  fleetEntries()
   .filter(isLive)
   .map((entry) => cardOf(ctx, entry)),
 );

export default fleet;

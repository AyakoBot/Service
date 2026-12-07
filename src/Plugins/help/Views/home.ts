import {
 ActionRowBuilder,
 ContainerBuilder,
 TextDisplayBuilder,
 type ButtonBuilder,
} from '@discordjs/builders';

import { HelpCommand, HelpOption } from '../Classes/Commands.js';
import { HelpRoute } from '../Classes/Routes.js';
import { topicIcon } from '../Classes/Topics.js';
import { entryBlocks, settingsButton } from '../Util/blocks.js';
import { EntryKind, type CatalogEntry, type TopicGroup } from '../Util/catalog.js';
import {
 accentColor,
 fit,
 helpEmote,
 preview as previewNames,
 routeButton,
 selectRow,
 separator,
 type ViewContext,
} from '../Util/render.js';

const header = (ctx: ViewContext, ...lines: string[]): TextDisplayBuilder =>
 new TextDisplayBuilder().setContent(
  fit(
   [
    `## ${ctx.t.panel.title({ bot: ctx.data.botName })}`,
    ...(ctx.session.notice ? [`-# ${ctx.session.notice}`] : []),
    ...(ctx.data.degraded ? [`-# ${ctx.t.panel.botMissing()}`] : []),
    ...lines,
   ].join('\n'),
  ),
 );

const entryName = (ctx: ViewContext, entry: CatalogEntry): string =>
 entry.kind === EntryKind.RpActions ? ctx.t.topic.rpActions() : entry.name;

const preview = (ctx: ViewContext, entries: CatalogEntry[]): string =>
 previewNames(entries.map((entry) => entryName(ctx, entry)));

const settingsCount = (ctx: ViewContext, count: number): string =>
 count === 1 ? ctx.t.panel.setting() : ctx.t.panel.settings({ count });

const groupSummary = (ctx: ViewContext, { entries, settings }: TopicGroup) =>
 entries.length
  ? { count: String(entries.length), names: preview(ctx, entries) }
  : {
     count: settingsCount(ctx, settings.length),
     names: previewNames(settings.map((entry) => entry.name)),
    };

const topicLine = (ctx: ViewContext, group: TopicGroup): string => {
 const { count, names } = groupSummary(ctx, group);
 const icon = helpEmote(ctx.emotes.get(topicIcon[group.topic]));

 return `${icon}**${ctx.t.topics[group.topic]()}** \`${count}\` ${names}`;
};

const summary = (ctx: ViewContext): string => {
 const { slashCount, contextCount } = ctx.catalog;
 const commands =
  slashCount === 1 ? ctx.t.panel.command() : ctx.t.panel.commands({ count: slashCount });
 const counts = contextCount
  ? [commands, ctx.t.panel.rightClick({ count: contextCount })]
  : [commands];

 return ctx.t.panel.summary({ counts: counts.join(', ') });
};

const shortcutLine = (ctx: ViewContext): string => {
 const shortcut = ctx.t.panel.shortcut({
  help: ctx.mention(HelpCommand.Help),
  option: HelpOption.Command,
 });

 return `-# ${shortcut}`;
};

const topicSelect = (ctx: ViewContext) =>
 selectRow(
  ctx.plugin.getRoute(HelpRoute.Topic, ctx.sessionId),
  ctx.t.panel.pickTopic(),
  ctx.catalog.topics.map((group) => ({
   label: ctx.t.topics[group.topic](),
   description: groupSummary(ctx, group).names,
   value: group.topic,
  })),
 );

const footerRow = (ctx: ViewContext): ActionRowBuilder<ButtonBuilder> =>
 new ActionRowBuilder<ButtonBuilder>().addComponents(
  ...(ctx.data.settings.length ? [settingsButton(ctx)] : []),
  routeButton(ctx, HelpRoute.Search, ctx.t.base.t.Search()),
 );

const emptyHome = (ctx: ViewContext): ContainerBuilder => {
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(header(ctx, ctx.t.panel.empty()));

 if (!ctx.data.settings.length) return container;

 return container.addActionRowComponents(
  new ActionRowBuilder<ButtonBuilder>().addComponents(settingsButton(ctx)),
 );
};

const flatHome = (ctx: ViewContext): ContainerBuilder => {
 const blocks = entryBlocks(ctx, ctx.catalog.entries, 1);
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(header(ctx))
  .addSeparatorComponents(separator())
  .addSectionComponents(...blocks.sections);

 if (blocks.rightClick) container.addTextDisplayComponents(blocks.rightClick);

 return container.addActionRowComponents(footerRow(ctx));
};

const topicHome = (ctx: ViewContext): ContainerBuilder =>
 new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(header(ctx, summary(ctx)))
  .addSeparatorComponents(separator())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    fit(ctx.catalog.topics.map((group) => topicLine(ctx, group)).join('\n')),
   ),
  )
  .addSeparatorComponents(separator())
  .addTextDisplayComponents(new TextDisplayBuilder().setContent(shortcutLine(ctx)))
  .addActionRowComponents(topicSelect(ctx))
  .addActionRowComponents(footerRow(ctx));

const home = (ctx: ViewContext): ContainerBuilder => {
 if (!ctx.catalog.entries.length) return emptyHome(ctx);

 return ctx.catalog.flat ? flatHome(ctx) : topicHome(ctx);
};

export default home;

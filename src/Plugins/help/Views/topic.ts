import { ContainerBuilder, TextDisplayBuilder } from '@discordjs/builders';

import type { HelpSettingsEntry } from '../Classes/HelpTypes.js';
import { topicIcon } from '../Classes/Topics.js';
import { entryBlocks, settingsButton } from '../Util/blocks.js';
import {
 accentColor,
 breadcrumb,
 emptyPanel,
 fit,
 helpEmote,
 navRow,
 preview,
 separator,
 type PanelView,
 type ViewContext,
} from '../Util/render.js';

const settingsCap = 6;

const settingsBlock = (ctx: ViewContext, settings: HelpSettingsEntry[]): TextDisplayBuilder =>
 new TextDisplayBuilder().setContent(
  fit(
   `**${ctx.t.base.t.Settings()}** · ${preview(
    settings.map((entry) => ctx.mention(entry.fullName)),
    settingsCap,
   )}`,
  ),
 );

const topicView = (ctx: ViewContext): PanelView => {
 const { topic } = ctx.session;
 const group = ctx.catalog.topics.find((candidate) => candidate.topic === topic);

 if (!topic || !group) return emptyPanel(ctx);

 const label = ctx.t.topics[topic]();
 const blocks = entryBlocks(ctx, group.entries, ctx.session.topicPage);
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    `${breadcrumb(ctx, [label])}\n## ${helpEmote(ctx.emotes.get(topicIcon[topic]))}${label}`,
   ),
  )
  .addSeparatorComponents(separator())
  .addSectionComponents(...blocks.sections);

 if (blocks.rightClick) container.addTextDisplayComponents(blocks.rightClick);
 if (group.settings.length) container.addTextDisplayComponents(settingsBlock(ctx, group.settings));

 const nav = navRow(ctx, {
  home: true,
  paging: { current: blocks.current, pages: blocks.pages },
  extra: group.settings.length ? [settingsButton(ctx)] : [],
 });

 if (nav) container.addActionRowComponents(nav);

 return { container, pages: blocks.pages };
};

export default topicView;

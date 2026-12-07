import { ContainerBuilder, TextDisplayBuilder } from '@discordjs/builders';

import { EmoteName } from '../../../Classes/EmoteName.js';
import { chunkByLength } from '../../../Util/fmt.js';
import { buttonEmoji } from '../../settings/Util/settingsEmotes.js';
import { HelpRoute } from '../Classes/Routes.js';
import { topicIcon, topicOfSettings } from '../Classes/Topics.js';
import { areaLabel, areaSelect, settingsAreas } from '../Util/blocks.js';
import {
 accentColor,
 breadcrumb,
 emptyPanel,
 fit,
 helpEmote,
 navRow,
 pageRow,
 routeButton,
 separator,
 type PanelView,
 type ViewContext,
} from '../Util/render.js';

const pageSize = 25;

const pagesOf = (lines: string[]): string[] =>
 Array.from({ length: Math.ceil(lines.length / pageSize) }, (_, index) =>
  lines.slice(index * pageSize, (index + 1) * pageSize),
 ).flatMap((slice) => chunkByLength(slice));

const commandsButton = (ctx: ViewContext, category: string) => {
 const topic = topicOfSettings(category);

 if (!topic || !ctx.catalog.topics.some((group) => group.topic === topic && group.entries.length)) {
  return [];
 }

 return [
  routeButton(ctx, HelpRoute.Commands, ctx.t.base.t.Commands()).setEmoji(
   buttonEmoji(ctx.emotes.get(topicIcon[topic])),
  ),
 ];
};

const settingsArea = (ctx: ViewContext): PanelView => {
 const areas = settingsAreas(ctx.data.settings);
 const area = areas.find(({ category }) => category === ctx.session.area);

 if (!area) return emptyPanel(ctx);

 const chunks = pagesOf(
  area.entries.map((entry) => `${ctx.mention(entry.fullName)} ${entry.description}`.trim()),
 );
 const pages = chunks.length;
 const current = Math.min(Math.max(ctx.session.page, 1), pages);
 const label = areaLabel(area.category);
 const crumbs = breadcrumb(ctx, [ctx.t.base.t.Settings(), label]);
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    `${crumbs}\n## ${helpEmote(ctx.emotes.get(EmoteName.Settings))}${label}`,
   ),
  )
  .addSeparatorComponents(separator())
  .addTextDisplayComponents(new TextDisplayBuilder().setContent(fit(chunks[current - 1]!)))
  .addActionRowComponents(areaSelect(ctx, areas, area.category));
 const pager = pageRow(ctx, current, pages);

 if (pager) container.addActionRowComponents(pager);

 const nav = navRow(ctx, { back: true, home: true, extra: commandsButton(ctx, area.category) });

 if (nav) container.addActionRowComponents(nav);

 return { container, pages };
};

export default settingsArea;

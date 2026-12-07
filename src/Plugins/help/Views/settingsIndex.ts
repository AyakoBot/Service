import { ContainerBuilder, TextDisplayBuilder } from '@discordjs/builders';

import { EmoteName } from '../../../Classes/EmoteName.js';
import { areaLabel, areaSelect, settingsAreas, type SettingsArea } from '../Util/blocks.js';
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

const areaLine = ({ category, entries }: SettingsArea): string =>
 `**${areaLabel(category)}** \`${entries.length}\` ${preview(entries.map((entry) => entry.name))}`;

const settingsIndex = (ctx: ViewContext): PanelView => {
 const areas = settingsAreas(ctx.data.settings);

 if (!areas.length) return emptyPanel(ctx);

 const title = ctx.t.base.t.Settings();
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    `${breadcrumb(ctx, [title])}\n## ${helpEmote(ctx.emotes.get(EmoteName.Settings))}${title}`,
   ),
  )
  .addSeparatorComponents(separator())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(fit(areas.map(areaLine).join('\n'))),
  )
  .addActionRowComponents(areaSelect(ctx, areas, null));
 const nav = navRow(ctx, { home: true });

 if (nav) container.addActionRowComponents(nav);

 return { container, pages: 1 };
};

export default settingsIndex;

import { ContainerBuilder, TextDisplayBuilder } from '@discordjs/builders';

import type { HelpCommandView } from '../Classes/HelpTypes.js';
import { isLeaf } from '../Util/catalog.js';
import {
 accentColor,
 commandCrumbs,
 emptyPanel,
 fit,
 navRow,
 optionLines,
 usageLine,
 type PanelView,
 type ViewContext,
} from '../Util/render.js';

const optionsBlock = (ctx: ViewContext, view: HelpCommandView): string[] =>
 view.options.length ? optionLines(ctx.t, view) : [ctx.t.options.noOptions()];

const leafView = (ctx: ViewContext): PanelView => {
 const view = ctx.session.path ? ctx.data.surface.byPath.get(ctx.session.path) : undefined;
 const top = view ? ctx.data.surface.byPath.get(view.path[0]!) : undefined;

 if (!view || !top || !isLeaf(view)) return emptyPanel(ctx);

 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    fit(
     [
      commandCrumbs(ctx, top, ...view.path.slice(1)),
      `## ${ctx.mention(view.fullName)}`,
      view.description,
      `**${ctx.t.base.t.Usage()}**`,
      usageLine(view),
      `**${ctx.t.base.t.Options()}**`,
      ...optionsBlock(ctx, view),
     ]
      .filter(Boolean)
      .join('\n'),
    ),
   ),
  );
 const nav = navRow(ctx, { back: true, home: true, share: true });

 if (nav) container.addActionRowComponents(nav);

 return { container, pages: 1 };
};

export default leafView;

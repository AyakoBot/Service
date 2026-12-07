import { ContainerBuilder, TextDisplayBuilder } from '@discordjs/builders';

import { groupLabel, groupSelect, subcommandsLine } from '../Util/blocks.js';
import { groupsOf, isLeaf, type CommandGroup } from '../Util/catalog.js';
import { pathOf } from '../Util/path.js';
import {
 accentColor,
 commandCrumbs,
 emptyPanel,
 fit,
 navRow,
 preview,
 separator,
 type PanelView,
 type ViewContext,
} from '../Util/render.js';

const groupLine = (ctx: ViewContext, group: CommandGroup): string =>
 `\`${groupLabel(ctx, group)}\` ${group.leaves.length}: ${preview(
  group.leaves.map((leaf) => leaf.name),
 )}`;

const commandView = (ctx: ViewContext): PanelView => {
 const name = ctx.session.path ? pathOf(ctx.session.path)[0] : undefined;
 const top = name ? ctx.data.surface.byPath.get(name) : undefined;
 const groups = top && !isLeaf(top) ? groupsOf(ctx.data.surface, top) : [];

 if (!top || !groups.length) return emptyPanel(ctx);

 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    [
     commandCrumbs(ctx, top),
     `## /${top.name}`,
     top.description,
     `-# ${subcommandsLine(ctx, top)}. ${ctx.t.command.pickGroup()}`,
    ]
     .filter(Boolean)
     .join('\n'),
   ),
  )
  .addSeparatorComponents(separator())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    fit(groups.map((group) => groupLine(ctx, group)).join('\n')),
   ),
  )
  .addActionRowComponents(groupSelect(ctx, groups, null));
 const nav = navRow(ctx, { back: true, home: true, share: true });

 if (nav) container.addActionRowComponents(nav);

 return { container, pages: 1 };
};

export default commandView;

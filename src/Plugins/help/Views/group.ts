import { ContainerBuilder, TextDisplayBuilder } from '@discordjs/builders';

import type { HelpCommandView } from '../Classes/HelpTypes.js';
import { HelpRoute } from '../Classes/Routes.js';
import { groupLabel, groupSelect, groupSlot } from '../Util/blocks.js';
import { groupKey } from '../Util/catalog.js';
import {
 accentColor,
 commandCrumbs,
 emptyPanel,
 fit,
 navRow,
 pageRow,
 selectRow,
 separator,
 usageToken,
 type PanelView,
 type ViewContext,
} from '../Util/render.js';

const pageBudget = 3000;

const leafBlock = (ctx: ViewContext, leaf: HelpCommandView): string =>
 [
  ctx.mention(leaf.fullName),
  leaf.description,
  `-# ${leaf.options.length ? leaf.options.map(usageToken).join(' ') : ctx.t.topic.noOptions()}`,
 ]
  .filter(Boolean)
  .join('\n');

const pagesOf = (blocks: string[]): number[][] => {
 const pages: number[][] = [];
 let length = pageBudget;

 blocks.forEach((block, index) => {
  if (length + block.length + 1 > pageBudget) {
   pages.push([]);
   length = 0;
  }

  pages[pages.length - 1]!.push(index);
  length += block.length + 1;
 });

 return pages;
};

const groupView = (ctx: ViewContext): PanelView => {
 const slot = groupSlot(ctx);

 if (!slot) return emptyPanel(ctx);

 const { top, groups, index } = slot;
 const group = groups[index]!;
 const blocks = group.leaves.map((leaf) => leafBlock(ctx, leaf));
 const pages = pagesOf(blocks);
 const current = Math.min(Math.max(ctx.session.page, 1), pages.length);
 const shown = pages[current - 1]!;
 const title = groupKey(top, group);
 const crumbs = commandCrumbs(ctx, top, groupLabel(ctx, group));
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(`${crumbs}\n## /${title}\n-# ${ctx.t.group.optional()}`),
  )
  .addSeparatorComponents(separator())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(fit(shown.map((leaf) => blocks[leaf]).join('\n'))),
  )
  .addActionRowComponents(
   selectRow(
    ctx.plugin.getRoute(HelpRoute.Leaf, ctx.sessionId),
    ctx.t.group.pickLeaf(),
    shown.map((leaf) => ({
     label: group.leaves[leaf]!.name,
     description: group.leaves[leaf]!.description,
     value: String(leaf),
    })),
   ),
  );

 if (groups.length > 1) container.addActionRowComponents(groupSelect(ctx, groups, index));

 const pager = pageRow(ctx, current, pages.length);

 if (pager) container.addActionRowComponents(pager);

 const nav = navRow(ctx, { back: true, home: true, share: true });

 if (nav) container.addActionRowComponents(nav);

 return { container, pages: pages.length };
};

export default groupView;

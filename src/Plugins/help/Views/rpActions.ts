import { ContainerBuilder, TextDisplayBuilder } from '@discordjs/builders';

import type { HelpCommandView } from '../Classes/HelpTypes.js';
import { isRpActionsGroup } from '../Classes/Topics.js';
import { EntryKind } from '../Util/catalog.js';
import {
 accentColor,
 breadcrumb,
 emptyPanel,
 fit,
 navRow,
 separator,
 type PanelView,
 type ViewContext,
} from '../Util/render.js';

const verbsBlock = (ctx: ViewContext, view: HelpCommandView): string =>
 [
  `**/${view.name}**`,
  view.leaves.map((leaf) => `\`${ctx.data.surface.byPath.get(leaf)?.name ?? leaf}\``).join(' '),
 ].join('\n');

const commandsBlock = (ctx: ViewContext, views: HelpCommandView[]): string[] =>
 views.length
  ? [`**${ctx.t.base.t.Commands()}**`, views.map((view) => `\`/${view.name}\``).join(' ')]
  : [];

const actionsText = (ctx: ViewContext, views: HelpCommandView[]): string =>
 [
  ...views.filter((view) => isRpActionsGroup(view.name)).map((view) => verbsBlock(ctx, view)),
  ...commandsBlock(
   ctx,
   views.filter((view) => !isRpActionsGroup(view.name)),
  ),
 ].join('\n');

const rpActionsView = (ctx: ViewContext): PanelView => {
 const entry = ctx.catalog.entries.find((candidate) => candidate.kind === EntryKind.RpActions);

 if (!entry) return emptyPanel(ctx);

 const title = ctx.t.topic.rpActions();
 const container = new ContainerBuilder()
  .setAccentColor(accentColor())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(
    `${breadcrumb(ctx, [ctx.t.topics[entry.topic](), title])}\n## ${title}`,
   ),
  )
  .addSeparatorComponents(separator())
  .addTextDisplayComponents(
   new TextDisplayBuilder().setContent(fit(actionsText(ctx, entry.views))),
  );
 const nav = navRow(ctx, { back: true, home: true, share: true });

 if (nav) container.addActionRowComponents(nav);

 return { container, pages: 1 };
};

export default rpActionsView;

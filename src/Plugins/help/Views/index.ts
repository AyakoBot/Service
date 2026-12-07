import { ContainerBuilder, TextDisplayBuilder } from '@discordjs/builders';

import { HelpView } from '../Classes/HelpSession.js';
import { fit, type PanelView, type ViewContext } from '../Util/render.js';

import command from './command.js';
import group from './group.js';
import home from './home.js';
import leaf from './leaf.js';
import rpActions from './rpActions.js';
import settingsArea from './settingsArea.js';
import settingsIndex from './settingsIndex.js';
import topic from './topic.js';

export const viewOf: Record<HelpView, (ctx: ViewContext) => PanelView> = {
 [HelpView.Home]: (ctx) => ({ container: home(ctx), pages: 1 }),
 [HelpView.Topic]: topic,
 [HelpView.Command]: command,
 [HelpView.Group]: group,
 [HelpView.Leaf]: leaf,
 [HelpView.Rp]: rpActions,
 [HelpView.Settings]: settingsIndex,
 [HelpView.Area]: settingsArea,
};

const noticeOf = (ctx: ViewContext): string | null =>
 ctx.session.view === HelpView.Home ? null : ctx.session.notice;

export const panelOf = (ctx: ViewContext): ContainerBuilder => {
 const { container } = viewOf[ctx.session.view](ctx);
 const notice = noticeOf(ctx);

 if (!notice) return container;

 const json = container.toJSON();

 return new ContainerBuilder({
  ...json,
  components: [
   new TextDisplayBuilder().setContent(fit(`-# ${notice}`)).toJSON(),
   ...json.components,
  ],
 });
};

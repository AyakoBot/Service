import { HelpView, blankSession, type SessionEntry } from '../Classes/HelpSession.js';
import type { HelpCommandView, HelpSurface } from '../Classes/HelpTypes.js';
import { queryLimit } from '../Classes/Routes.js';
import {
 isRpActionCommand,
 rpActionsName,
 topicOfCommand,
 type HelpTopic,
} from '../Classes/Topics.js';

import { topicPageSize } from './blocks.js';
import { EntryKind, groupKey, groupsOf, isLeaf, type Catalog } from './catalog.js';
import { MatchKind, resolveCommand } from './match.js';
import { HelpSource } from './normalize.js';
import { fullNameOf } from './path.js';
import type { ViewContext } from './render.js';

const topicPageOf = (catalog: Catalog, topic: HelpTopic, name: string): number => {
 const cards = (catalog.topics.find((group) => group.topic === topic)?.entries ?? []).filter(
  (entry) => entry.kind !== EntryKind.ContextMenu,
 );
 const index = cards.findIndex((entry) => entry.name === name);

 return Math.floor(Math.max(index, 0) / topicPageSize) + 1;
};

const leafPage = (target: HelpCommandView): Partial<SessionEntry> => ({
 view: HelpView.Leaf,
 path: target.fullName,
 group: target.path.length > 1 ? fullNameOf(target.path.slice(0, -1)) : null,
});

const parentPage = (surface: HelpSurface, target: HelpCommandView): Partial<SessionEntry> => {
 const groups = target.path.length === 1 ? groupsOf(surface, target) : [];

 if (groups.length > 1) return { view: HelpView.Command, path: target.fullName };

 return {
  view: HelpView.Group,
  path: target.fullName,
  group: groups[0] ? groupKey(target, groups[0]) : target.fullName,
 };
};

const viewPage = (surface: HelpSurface, target: HelpCommandView): Partial<SessionEntry> => {
 if (target.source !== HelpSource.Slash) return { view: HelpView.Topic };
 if (isRpActionCommand(target.path[0]!)) return { view: HelpView.Rp };

 return isLeaf(target) ? leafPage(target) : parentPage(surface, target);
};

export const pageFor = (
 catalog: Catalog,
 surface: HelpSurface,
 target: HelpCommandView,
): Partial<SessionEntry> => {
 const top = target.path[0]!;
 const topic = topicOfCommand(top);

 return {
  path: null,
  group: null,
  page: 1,
  ...viewPage(surface, target),
  topic,
  topicPage: topicPageOf(catalog, topic, isRpActionCommand(top) ? rpActionsName : top),
 };
};

const quoted = (text: string): string => `\`${text.replaceAll('`', '').slice(0, queryLimit)}\``;

const nothingNotice = (ctx: ViewContext, query: string, closest: string[]): string | null => {
 if (!query) return null;

 const nothing = ctx.t.panel.nothing({ query: quoted(query) });

 return closest.length
  ? `${nothing} ${ctx.t.panel.closest({ closest: closest.map(quoted).join(', ') })}`
  : nothing;
};

export const resolvedPage = (ctx: ViewContext, raw: string): Partial<SessionEntry> => {
 const query = raw.trim();
 const match = resolveCommand(ctx.data.surface, query);

 if (!match.target) return { ...blankSession, notice: nothingNotice(ctx, query, match.closest) };

 const page = pageFor(ctx.catalog, ctx.data.surface, match.target);

 if (match.kind !== MatchKind.Fuzzy) return page;

 return {
  ...page,
  notice: ctx.t.panel.notFound({ query: quoted(query), closest: quoted(match.closest[0] ?? '') }),
 };
};

import { TextDisplayBuilder, type ButtonBuilder, type SectionBuilder } from '@discordjs/builders';

import { EmoteName } from '../../../Classes/EmoteName.js';
import { buttonEmoji } from '../../settings/Util/settingsEmotes.js';
import type { HelpCommandView, HelpSettingsEntry } from '../Classes/HelpTypes.js';
import { HelpRoute } from '../Classes/Routes.js';

import { EntryKind, groupsOf, isLeaf, type CatalogEntry, type CommandGroup } from './catalog.js';
import { HelpSource } from './normalize.js';
import { pathOf } from './path.js';
import {
 card,
 detailsButton,
 fit,
 preview,
 routeButton,
 selectRow,
 type ViewContext,
} from './render.js';

export interface EntryBlocks {
 sections: SectionBuilder[];
 rightClick: TextDisplayBuilder | null;
 current: number;
 pages: number;
}

export interface GroupSlot {
 top: HelpCommandView;
 groups: CommandGroup[];
 index: number;
}

export interface SettingsArea {
 category: string;
 entries: HelpSettingsEntry[];
}

export const topicPageSize = 8;

const body = (...lines: string[]): string => lines.filter(Boolean).join('\n');

const optionsLine = (ctx: ViewContext, view: HelpCommandView): string => {
 const count = view.options.length;

 if (!count) return ctx.t.topic.noOptions();

 return count === 1 ? ctx.t.topic.option() : ctx.t.topic.options({ count });
};

export const subcommandsLine = (ctx: ViewContext, view: HelpCommandView): string => {
 const count = view.leaves.length;
 const groups = groupsOf(ctx.data.surface, view).filter((group) => group.name !== null).length;
 const subcommands = count === 1 ? ctx.t.topic.subcommand() : ctx.t.topic.subcommands({ count });

 if (!groups) return subcommands;

 const inGroups = groups === 1 ? ctx.t.topic.inGroup() : ctx.t.topic.inGroups({ count: groups });

 return `${subcommands} ${inGroups}`;
};

const commandCard = (ctx: ViewContext, view: HelpCommandView, button: ButtonBuilder) =>
 isLeaf(view)
  ? card(ctx.mention(view.fullName), body(view.description, `-# ${optionsLine(ctx, view)}`), button)
  : card(
     `**/${view.fullName}**`,
     body(view.description, `-# ${subcommandsLine(ctx, view)}`),
     button,
    );

const actionCount = (entry: CatalogEntry): number =>
 new Set(entry.views.flatMap((view) => view.leaves.map((leaf) => pathOf(leaf).at(-1)))).size;

const entryCard = (ctx: ViewContext, entry: CatalogEntry, index: number): SectionBuilder =>
 entry.kind === EntryKind.RpActions
  ? card(
     `**${ctx.t.topic.rpActions()}**`,
     `-# ${ctx.t.topic.actions({ count: actionCount(entry) })}`,
     detailsButton(ctx, index),
    )
  : commandCard(ctx, entry.views[0]!, detailsButton(ctx, index));

const rightClickLine = (ctx: ViewContext, view: HelpCommandView): string => {
 const hint =
  view.source === HelpSource.UserContext ? ctx.t.topic.onUser() : ctx.t.topic.onMessage();

 return `${view.name}: ${[view.description, hint].filter(Boolean).join(', ')}`;
};

const rightClickBlock = (ctx: ViewContext, menus: CatalogEntry[]): TextDisplayBuilder | null =>
 menus.length
  ? new TextDisplayBuilder().setContent(
     fit(
      [
       `**${ctx.t.topic.rightClick()}**`,
       ...menus.map((entry) => rightClickLine(ctx, entry.views[0]!)),
      ].join('\n'),
     ),
    )
  : null;

export const entryBlocks = (
 ctx: ViewContext,
 entries: CatalogEntry[],
 page: number,
): EntryBlocks => {
 const cards = entries
  .map((entry, index) => ({ entry, index }))
  .filter(({ entry }) => entry.kind !== EntryKind.ContextMenu);
 const pages = Math.max(1, Math.ceil(cards.length / topicPageSize));
 const current = Math.min(Math.max(page, 1), pages);

 return {
  sections: cards
   .slice((current - 1) * topicPageSize, current * topicPageSize)
   .map(({ entry, index }) => entryCard(ctx, entry, index)),
  rightClick: rightClickBlock(
   ctx,
   entries.filter((entry) => entry.kind === EntryKind.ContextMenu),
  ),
  current,
  pages,
 };
};

export const settingsButton = (ctx: ViewContext): ButtonBuilder =>
 routeButton(ctx, HelpRoute.Settings, ctx.t.base.t.Settings()).setEmoji(
  buttonEmoji(ctx.emotes.get(EmoteName.Settings)),
 );

export const groupSlot = (ctx: ViewContext): GroupSlot | null => {
 const view = ctx.session.group ? ctx.data.surface.byPath.get(ctx.session.group) : undefined;
 const top = view ? ctx.data.surface.byPath.get(view.path[0]!) : undefined;

 if (!view || !top || view.path.length > 2) return null;

 const groups = groupsOf(ctx.data.surface, top);
 const name = view.path.length === 1 ? null : view.name;
 const index = groups.findIndex((group) => group.name === name);

 return index < 0 || !groups[index]!.leaves.length ? null : { top, groups, index };
};

export const groupLabel = (ctx: ViewContext, group: CommandGroup): string =>
 group.name ?? ctx.t.base.t.General();

export const groupSelect = (ctx: ViewContext, groups: CommandGroup[], current: number | null) =>
 selectRow(
  ctx.plugin.getRoute(HelpRoute.Group, ctx.sessionId),
  ctx.t.command.groupSelect(),
  groups.map((group, index) => ({
   label: groupLabel(ctx, group),
   description: preview(group.leaves.map((leaf) => leaf.name)),
   value: String(index),
   isDefault: index === current,
  })),
 );

export const settingsAreas = (settings: HelpSettingsEntry[]): SettingsArea[] => {
 const areas = new Map<string, HelpSettingsEntry[]>();

 settings.forEach((entry) =>
  areas.set(entry.category, [...(areas.get(entry.category) ?? []), entry]),
 );

 return [...areas].map(([category, entries]) => ({ category, entries }));
};

export const areaLabel = (category: string): string =>
 `${category.charAt(0).toUpperCase()}${category.slice(1)}`;

export const areaSelect = (ctx: ViewContext, areas: SettingsArea[], current: string | null) =>
 selectRow(
  ctx.plugin.getRoute(HelpRoute.Area, ctx.sessionId),
  ctx.t.settings.pickArea(),
  areas.map(({ category, entries }) => ({
   label: areaLabel(category),
   description: preview(entries.map((entry) => entry.name)),
   value: category,
   isDefault: category === current,
  })),
 );

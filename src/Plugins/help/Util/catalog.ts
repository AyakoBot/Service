import { settingsCommandName } from '../../../Util/buildCommandBody.js';
import { HelpCommand } from '../Classes/Commands.js';
import type {
 HelpCommandView,
 HelpPanelData,
 HelpSettingsEntry,
 HelpSurface,
} from '../Classes/HelpTypes.js';
import {
 HelpTopic,
 isRpActionCommand,
 rpActionsName,
 topicOfCommand,
 topicOfSettings,
} from '../Classes/Topics.js';

import { fullNameOf, pathKey } from './path.js';

export enum EntryKind {
 Command = 'command',
 RpActions = 'rp-actions',
 ContextMenu = 'context-menu',
}

export interface CatalogEntry {
 kind: EntryKind;
 name: string;
 topic: HelpTopic;
 views: HelpCommandView[];
}

export interface TopicGroup {
 topic: HelpTopic;
 entries: CatalogEntry[];
 settings: HelpSettingsEntry[];
}

export interface Catalog {
 topics: TopicGroup[];
 entries: CatalogEntry[];
 flat: boolean;
 slashCount: number;
 contextCount: number;
}

export interface CommandGroup {
 name: string | null;
 leaves: HelpCommandView[];
}

const flatLimit = 8;

const skipped = new Set<string>([HelpCommand.Help, settingsCommandName]);

const entryOf = (kind: EntryKind, view: HelpCommandView): CatalogEntry => ({
 kind,
 name: view.name,
 topic: topicOfCommand(view.name),
 views: [view],
});

const rpActionsEntry = (views: HelpCommandView[]): CatalogEntry[] =>
 views.length
  ? [
     {
      kind: EntryKind.RpActions,
      name: rpActionsName,
      topic: topicOfCommand(views[0]!.name),
      views: [...views].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
     },
    ]
  : [];

const entriesOf = (surface: HelpSurface): CatalogEntry[] => {
 const listed = surface.topLevel.filter((view) => !skipped.has(view.name));

 return [
  ...listed
   .filter((view) => !isRpActionCommand(view.name))
   .map((view) => entryOf(EntryKind.Command, view)),
  ...rpActionsEntry(listed.filter((view) => isRpActionCommand(view.name))),
  ...surface.contextMenus.map((view) => entryOf(EntryKind.ContextMenu, view)),
 ];
};

const byKindThenName = (a: CatalogEntry, b: CatalogEntry): number =>
 Number(a.kind === EntryKind.ContextMenu) - Number(b.kind === EntryKind.ContextMenu) ||
 a.name.localeCompare(b.name);

export const buildCatalog = (data: HelpPanelData): Catalog => {
 const all = entriesOf(data.surface);
 const topics = Object.values(HelpTopic)
  .map((topic) => ({
   topic,
   entries: all.filter((entry) => entry.topic === topic).sort(byKindThenName),
   settings: data.settings.filter((entry) => topicOfSettings(entry.category) === topic),
  }))
  .filter((group) => group.entries.length || group.settings.length);
 const entries = topics.flatMap((group) => group.entries);
 const contextCount = entries.filter((entry) => entry.kind === EntryKind.ContextMenu).length;

 return {
  topics,
  entries,
  flat: entries.length <= flatLimit,
  slashCount: entries.length - contextCount,
  contextCount,
 };
};

const childrenOf = (surface: HelpSurface, parent: HelpCommandView): HelpCommandView[] =>
 [...surface.byPath.values()].filter(
  (child) =>
   child.path.length === parent.path.length + 1 &&
   pathKey(child.path.slice(0, -1)) === pathKey(parent.path),
 );

export const isLeaf = (view: HelpCommandView): boolean =>
 view.leaves.length === 1 && view.leaves[0] === view.fullName;

export const groupsOf = (surface: HelpSurface, top: HelpCommandView): CommandGroup[] => {
 const children = childrenOf(surface, top);
 const direct = children.filter(isLeaf);
 const groups = children
  .filter((child) => !isLeaf(child))
  .map((group) => ({ name: group.name, leaves: childrenOf(surface, group) }));

 return direct.length ? [{ name: null, leaves: direct }, ...groups] : groups;
};

export const groupKey = (top: HelpCommandView, group: CommandGroup): string =>
 group.name ? fullNameOf([top.name, group.name]) : top.name;

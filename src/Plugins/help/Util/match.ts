import { compareTwoStrings } from 'string-similarity';

import type { HelpCommandView, HelpSurface } from '../Classes/HelpTypes.js';
import { HelpSource } from './normalize.js';
import { pathKey, pathOf } from './path.js';

export enum MatchKind {
 Exact = 'exact',
 Name = 'name',
 Fuzzy = 'fuzzy',
 None = 'none',
}

export interface MatchResult {
 kind: MatchKind;
 target: HelpCommandView | null;
 closest: string[];
}

interface Scored {
 view: HelpCommandView;
 score: number;
}

const confidence = 0.7;
const closestSize = 3;

const normalized = (raw: string): string =>
 raw.trim().replace(/^\/+/, '').trim().replace(/\s+/g, ' ').toLowerCase();

const candidates = (surface: HelpSurface): HelpCommandView[] => [
 ...surface.byPath.values(),
 ...surface.contextMenus,
];

const ranked = (views: HelpCommandView[], query: string): Scored[] =>
 views
  .map((view) => ({ view, score: compareTwoStrings(view.fullName.toLowerCase(), query) }))
  .sort((a, b) => b.score - a.score);

const exactPath = (surface: HelpSurface, query: string): HelpCommandView | null =>
 surface.byPath.get(pathKey(pathOf(query))) ?? null;

const bareName = (surface: HelpSurface, query: string): HelpCommandView | null =>
 surface.byName.get(query)?.find((entry) => entry.source === HelpSource.Slash) ??
 surface.contextMenus.find((entry) => entry.name.toLowerCase() === query) ??
 null;

export const resolveCommand = (surface: HelpSurface, raw: string): MatchResult => {
 const query = normalized(raw);
 if (!query) return { kind: MatchKind.None, target: null, closest: [] };

 const exact = exactPath(surface, query);
 if (exact) return { kind: MatchKind.Exact, target: exact, closest: [] };

 const named = bareName(surface, query);
 if (named) return { kind: MatchKind.Name, target: named, closest: [named.fullName] };

 const scored = ranked(candidates(surface), query);
 const closest = scored.slice(0, closestSize).map((entry) => entry.view.fullName);
 const best = scored[0];

 if (!best || best.score < confidence) return { kind: MatchKind.None, target: null, closest };

 return { kind: MatchKind.Fuzzy, target: best.view, closest };
};

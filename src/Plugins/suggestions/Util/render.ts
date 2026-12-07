import { SuggestionStatus, type Suggestion as SuggestionRow } from '@ayako/database';

import type { EmoteSet } from '../../../Classes/EmojiRegistry.js';
import { serverVars } from '../../../Util/placeholderVars.js';
import type { SavedContent } from '../../../Util/savedRef.js';
import type SuggestionsPlugin from '../Plugin.js';

import buildSurface, { suggestionVars, type SuggestionSurface, type SuggestionView } from './surface.js';

export const viewOf = (row: SuggestionRow): SuggestionView => ({
 author: row.author,
 authorName: row.authorName,
 anon: row.anon,
 content: row.content,
 media: row.media,
 upvotes: row.upvoted.length,
 downvotes: row.downvoted.length,
 verdict:
  row.status === SuggestionStatus.Open
   ? null
   : { accepted: row.status === SuggestionStatus.Accepted, reason: row.reason, tldr: row.tldr },
});

export const designOf = (row: SuggestionRow) => row.design as unknown as SavedContent | null;

export default async function render(
 this: SuggestionsPlugin,
 guildId: string,
 emotes: EmoteSet,
 view: SuggestionView,
 design: SavedContent | null,
): Promise<SuggestionSurface> {
 const t = await this.t(guildId);
 const vars = { ...(await serverVars.call(this, guildId)), ...suggestionVars(t, view) };

 return buildSurface(t, emotes, this.getRoute, view, design, vars);
}

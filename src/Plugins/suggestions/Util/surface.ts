import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 MediaGalleryBuilder,
 MediaGalleryItemBuilder,
 SeparatorBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import { ButtonStyle } from '@discordjs/core';
import {
 ComponentType,
 MessageFlags,
 type APIEmbed,
 type APIMessageTopLevelComponent,
} from 'discord-api-types/v10';

import type { BaseLang } from '../../../Classes/abstracts/Plugin.js';
import constants from '../../../Classes/Constants.js';
import type { EmoteSet } from '../../../Classes/EmojiRegistry.js';
import { Colors } from '../../../Types/index.js';
import interpolate from '../../../Util/interpolate.js';
import type { PlaceholderVars } from '../../../Util/placeholderVars.js';
import type { SavedContent } from '../../../Util/savedRef.js';
import type { TranslatorType } from '../../../Util/translator.js';
import { buttonEmoji } from '../../settings/Util/settingsEmotes.js';
import { SuggestionsRoute } from '../Classes/Routes.js';
import en from '../Language/en-GB.json' with { type: 'json' };

export type Translator = TranslatorType<typeof en> & { base: BaseLang };

type RouteFn = (name: string, ...args: string[]) => string;

export interface Verdict {
 accepted: boolean;
 reason: string | null;
 tldr: string | null;
}

export interface SuggestionView {
 author: string;
 authorName: string | null;
 anon: boolean;
 content: string;
 media: string[];
 upvotes: number;
 downvotes: number;
 verdict: Verdict | null;
}

export interface SuggestionSurface {
 flags: MessageFlags | 0;
 components: APIMessageTopLevelComponent[];
 embeds: APIEmbed[];
}

const statusText = (t: Translator, verdict: Verdict | null) => {
 if (!verdict) return t.suggestion.open();
 return verdict.accepted ? t.suggestion.accepted() : t.suggestion.rejected();
};

const authorLabel = (t: Translator, view: SuggestionView) =>
 view.author ? `<@${view.author}>` : (view.authorName ?? t.base.t.unknownUser());

export const suggestionVars = (t: Translator, view: SuggestionView): PlaceholderVars => ({
 suggestion: view.content,
 user: view.anon ? t.suggestion.anonymous() : authorLabel(t, view),
 upvotes: String(view.upvotes),
 downvotes: String(view.downvotes),
 status: statusText(t, view.verdict),
 reason: view.verdict?.reason ?? '',
 tldr: view.verdict?.tldr ?? '',
});

const voteRow = (t: Translator, emotes: EmoteSet, route: RouteFn, view: SuggestionView) =>
 new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder()
   .setStyle(ButtonStyle.Success)
   .setCustomId(route(SuggestionsRoute.Up))
   .setEmoji(buttonEmoji(emotes.upvote))
   .setLabel(String(view.upvotes)),
  new ButtonBuilder()
   .setStyle(ButtonStyle.Danger)
   .setCustomId(route(SuggestionsRoute.Down))
   .setEmoji(buttonEmoji(emotes.downvote))
   .setLabel(String(view.downvotes)),
  new ButtonBuilder()
   .setStyle(ButtonStyle.Secondary)
   .setCustomId(route(SuggestionsRoute.View))
   .setEmoji(buttonEmoji(emotes.member))
   .setLabel(t.suggestion.view()),
 );

const moderationRow = (t: Translator, emotes: EmoteSet, route: RouteFn, view: SuggestionView) =>
 new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder()
   .setStyle(ButtonStyle.Success)
   .setCustomId(route(SuggestionsRoute.Accept))
   .setLabel(t.suggestion.accept()),
  new ButtonBuilder()
   .setStyle(ButtonStyle.Danger)
   .setCustomId(route(SuggestionsRoute.Reject))
   .setLabel(t.suggestion.reject()),
  ...(view.author
   ? [
      new ButtonBuilder()
       .setStyle(ButtonStyle.Secondary)
       .setCustomId(route(SuggestionsRoute.Ban))
       .setEmoji(buttonEmoji(emotes.ban)),
     ]
   : []),
  new ButtonBuilder()
   .setStyle(ButtonStyle.Secondary)
   .setCustomId(route(SuggestionsRoute.Delete))
   .setEmoji(buttonEmoji(emotes.trash)),
 );

const deleteRow = (t: Translator, emotes: EmoteSet, route: RouteFn) =>
 new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder()
   .setStyle(ButtonStyle.Secondary)
   .setCustomId(route(SuggestionsRoute.Delete))
   .setEmoji(buttonEmoji(emotes.trash))
   .setLabel(t.base.t.Delete()),
 );

const rows = (t: Translator, emotes: EmoteSet, route: RouteFn, view: SuggestionView) =>
 view.verdict
  ? [deleteRow(t, emotes, route)]
  : [voteRow(t, emotes, route, view), moderationRow(t, emotes, route, view)];

const verdictText = (t: Translator, emotes: EmoteSet, verdict: Verdict) => {
 const { getEmote } = constants.formatters;
 const icon = getEmote(verdict.accepted ? emotes.tickWithBackground : emotes.crossWithBackground);

 return [
  `### ${icon} ${statusText(t, verdict)}`,
  ...(verdict.reason ? [verdict.reason] : []),
  ...(verdict.tldr ? [`**${t.suggestion.tldr()}:** ${verdict.tldr}`] : []),
 ].join('\n');
};

const verdictEmbed = (t: Translator, verdict: Verdict): APIEmbed => ({
 color: verdict.accepted ? Colors.Success : Colors.Danger,
 author: { name: statusText(t, verdict) },
 ...(verdict.reason ? { description: verdict.reason } : {}),
 ...(verdict.tldr ? { fields: [{ name: t.suggestion.tldr(), value: verdict.tldr }] } : {}),
});

const gallery = (media: string[]): APIMessageTopLevelComponent[] =>
 media.length
  ? [{ type: ComponentType.MediaGallery, items: media.map((url) => ({ media: { url } })) }]
  : [];

const defaultLayout = (
 t: Translator,
 emotes: EmoteSet,
 route: RouteFn,
 view: SuggestionView,
): APIMessageTopLevelComponent[] => {
 const { getEmote } = constants.formatters;
 const header = `### ${getEmote(emotes.bulb)} ${t.suggestion.title()}${
  view.anon ? '' : `\n${t.suggestion.by({ user: authorLabel(t, view) })}`
 }`;

 const container = new ContainerBuilder().addTextDisplayComponents(
  new TextDisplayBuilder().setContent(header),
  new TextDisplayBuilder().setContent(view.content),
 );

 if (view.media.length) {
  container.addMediaGalleryComponents(
   new MediaGalleryBuilder().addItems(
    view.media.map((url) => new MediaGalleryItemBuilder().setURL(url)),
   ),
  );
 }

 container.addSeparatorComponents(new SeparatorBuilder());
 if (view.verdict) {
  container.addTextDisplayComponents(
   new TextDisplayBuilder().setContent(verdictText(t, emotes, view.verdict)),
  );
 }
 container.addActionRowComponents(...rows(t, emotes, route, view));

 return [container.toJSON()];
};

const buildSurface = (
 t: Translator,
 emotes: EmoteSet,
 route: RouteFn,
 view: SuggestionView,
 design: SavedContent | null,
 vars: PlaceholderVars,
): SuggestionSurface => {
 const buttons = rows(t, emotes, route, view).map((row) => row.toJSON());

 if (design?.components) {
  return {
   flags: MessageFlags.IsComponentsV2,
   components: [
    ...interpolate(design.components, vars),
    ...gallery(view.media),
    ...(view.verdict
     ? [new TextDisplayBuilder().setContent(verdictText(t, emotes, view.verdict)).toJSON()]
     : []),
    ...buttons,
   ],
   embeds: [],
  };
 }

 if (design?.embed) {
  const embed = interpolate(design.embed, vars);
  const [image] = view.media;

  return {
   flags: 0,
   components: buttons,
   embeds: [
    image && !embed.image ? { ...embed, image: { url: image } } : embed,
    ...(view.verdict ? [verdictEmbed(t, view.verdict)] : []),
   ],
  };
 }

 return {
  flags: MessageFlags.IsComponentsV2,
  components: defaultLayout(t, emotes, route, view),
  embeds: [],
 };
};

export default buildSurface;

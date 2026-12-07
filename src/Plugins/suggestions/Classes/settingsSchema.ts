import { PresenceActivityType, type SuggestionSetting } from '@ayako/database';
import { ChannelType } from 'discord-api-types/v10';

import { EmoteName } from '../../../Classes/EmoteName.js';
import { customBotOnly } from '../../../Util/botProfile.js';
import type { CommandMention } from '../../../Util/commandMention.js';
import {
 MessagePlaceholder,
 renderPlaceholderList,
 withServerPlaceholders,
} from '../../../Util/messagePlaceholders.js';
import { savedDesignField, type SavedDesignColumns } from '../../../Util/savedRef.js';
import { EditorType } from '../../settings/EditorType.js';
import { FieldArity, type SettingsSchemaDef } from '../../settings/SettingsSchema.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import {
 BotProfilePart,
 suggestionBotTokenTransform,
 suggestionPresenceEmojiTransform,
 suggestionProfileImageTransform,
 suggestionProfileVirtual,
} from '../Util/botToken.js';
import type { Translator } from '../Util/surface.js';

import { commandName } from './Routes.js';

export enum SuggestionsGroups {
 General = 'general',
 Cleanup = 'cleanup',
 Access = 'access',
 Bot = 'bot',
 Presence = 'presence',
 Profile = 'profile',
}

type SuggestionsVirtualColumns = {
 design: string | null;
 profileNick: string | null;
 profileAvatar: string | null;
 profileBanner: string | null;
 profileBio: string | null;
};

export const suggestionPlaceholders = withServerPlaceholders(
 MessagePlaceholder.User,
 MessagePlaceholder.Suggestion,
 MessagePlaceholder.Upvotes,
 MessagePlaceholder.Downvotes,
 MessagePlaceholder.Status,
 MessagePlaceholder.Reason,
 MessagePlaceholder.Tldr,
);

const placeholderList = renderPlaceholderList(suggestionPlaceholders);
const suggestionAppends = 12;

export const designColumns: SavedDesignColumns = { embed: 'embed', components: 'components' };

const settingsSchema = {
 table: 'suggestionSetting',
 rowKey: 'id',
 multiRow: false,
 title: (t: Translator) => t.settings.configTitle(),
 overviewDescription: (t: Translator) => t.settings.overviewDescription(),
 rowLabel: (t: Translator) => t.settings.configTitle(),
 groups: [
  {
   id: SuggestionsGroups.General,
   label: (t: Translator) => t.settings.groups.general(),
   emote: EmoteName.Bulb,
   fields: [
    {
     column: 'active',
     editor: EditorType.Boolean,
     headerToggle: true,
     label: (t: Translator) => t.settings.fields.active(),
     description: (t: Translator) => t.settings.descriptions.active(),
    },
    {
     column: 'channel',
     editor: EditorType.Channel,
     channelTypes: [ChannelType.GuildText, ChannelType.GuildAnnouncement],
     required: true,
     label: (t: Translator) => t.settings.fields.channel(),
     description: (t: Translator) => t.settings.descriptions.channel(),
    },
    {
     column: 'design',
     editor: EditorType.SavedDesign,
     emote: EmoteName.Message,
     arity: FieldArity.Single,
     label: (t: Translator) => t.settings.fields.design(),
     description: (t: Translator) => t.settings.descriptions.design({ list: placeholderList }),
     ...savedDesignField('suggestionSetting', designColumns, suggestionAppends),
    },
    {
     column: 'anonVote',
     editor: EditorType.Boolean,
     label: (t: Translator) => t.settings.fields.anonVote(),
     description: (t: Translator) => t.settings.descriptions.anonVote(),
    },
    {
     column: 'anonSuggestion',
     editor: EditorType.Boolean,
     label: (t: Translator) => t.settings.fields.anonSuggestion(),
     description: (t: Translator) => t.settings.descriptions.anonSuggestion(),
    },
    {
     column: 'dmAuthor',
     editor: EditorType.Boolean,
     label: (t: Translator) => t.settings.fields.dmAuthor(),
     description: (t: Translator) => t.settings.descriptions.dmAuthor(),
    },
    {
     column: 'pingRoles',
     editor: EditorType.Roles,
     arity: FieldArity.Multi,
     label: (t: Translator) => t.settings.fields.pingRoles(),
     description: (t: Translator) => t.settings.descriptions.pingRoles(),
    },
    {
     column: 'pingUsers',
     editor: EditorType.Users,
     arity: FieldArity.Multi,
     label: (t: Translator) => t.settings.fields.pingUsers(),
     description: (t: Translator) => t.settings.descriptions.pingUsers(),
    },
   ],
  },
  {
   id: SuggestionsGroups.Cleanup,
   label: (t: Translator) => t.settings.groups.cleanup(),
   emote: EmoteName.Trash,
   fields: [
    {
     column: 'deleteApproved',
     editor: EditorType.Boolean,
     label: (t: Translator) => t.settings.fields.deleteApproved(),
     description: (t: Translator) => t.settings.descriptions.deleteApproved(),
    },
    {
     column: 'deleteApprovedAfter',
     editor: EditorType.Duration,
     label: (t: Translator) => t.settings.fields.deleteApprovedAfter(),
     description: (t: Translator) => t.settings.descriptions.deleteApprovedAfter(),
    },
    {
     column: 'deleteDenied',
     editor: EditorType.Boolean,
     label: (t: Translator) => t.settings.fields.deleteDenied(),
     description: (t: Translator) => t.settings.descriptions.deleteDenied(),
    },
    {
     column: 'deleteDeniedAfter',
     editor: EditorType.Duration,
     label: (t: Translator) => t.settings.fields.deleteDeniedAfter(),
     description: (t: Translator) => t.settings.descriptions.deleteDeniedAfter(),
    },
   ],
  },
  {
   id: SuggestionsGroups.Access,
   label: (t: Translator) => t.settings.groups.access(),
   emote: EmoteName.Lock,
   fields: [
    {
     column: 'approverRoles',
     editor: EditorType.Roles,
     arity: FieldArity.Multi,
     label: (t: Translator) => t.settings.fields.approverRoles(),
     description: (t: Translator) => t.settings.descriptions.approverRoles(),
    },
    {
     column: 'noVoteRoles',
     editor: EditorType.Roles,
     arity: FieldArity.Multi,
     label: (t: Translator) => t.settings.fields.noVoteRoles(),
     description: (t: Translator) => t.settings.descriptions.noVoteRoles(),
    },
    {
     column: 'noVoteUsers',
     editor: EditorType.Users,
     arity: FieldArity.Multi,
     label: (t: Translator) => t.settings.fields.noVoteUsers(),
     description: (t: Translator) => t.settings.descriptions.noVoteUsers(),
    },
    {
     column: 'noSendRoles',
     editor: EditorType.Roles,
     arity: FieldArity.Multi,
     label: (t: Translator) => t.settings.fields.noSendRoles(),
     description: (t: Translator) => t.settings.descriptions.noSendRoles(),
    },
    {
     column: 'noSendUsers',
     editor: EditorType.Users,
     arity: FieldArity.Multi,
     label: (t: Translator) => t.settings.fields.noSendUsers(),
     description: (t: Translator) => t.settings.descriptions.noSendUsers(),
    },
   ],
  },
  {
   id: SuggestionsGroups.Bot,
   label: (t: Translator) => t.settings.groups.bot(),
   emote: EmoteName.Bot,
   fields: [
    {
     column: 'botToken',
     editor: EditorType.BotToken,
     emote: EmoteName.Lock,
     arity: FieldArity.Single,
     secret: true,
     transform: suggestionBotTokenTransform,
     label: (t: Translator) => t.settings.fields.botToken(),
     description: (t: Translator) => t.settings.descriptions.botToken(),
    },
   ],
  },
  {
   id: SuggestionsGroups.Presence,
   label: (t: Translator) => t.settings.groups.presence(),
   emote: EmoteName.Activity,
   fields: [
    {
     column: 'presenceType',
     editor: EditorType.PresenceActivityType,
     emote: EmoteName.Activity,
     arity: FieldArity.Single,
     showIf: customBotOnly(en.settings.reasons.customBotOnly),
     label: (t: Translator) => t.settings.fields.presenceType(),
     description: (t: Translator) => t.settings.descriptions.presenceType(),
     options: Object.values(PresenceActivityType).map((value) => ({
      value,
      label: (t: Translator) => t.settings.presenceTypes[value](),
     })),
    },
    {
     column: 'presenceText',
     editor: EditorType.String,
     emote: EmoteName.Message,
     showIf: customBotOnly(en.settings.reasons.customBotOnly),
     label: (t: Translator) => t.settings.fields.presenceText(),
     description: (t: Translator) => t.settings.descriptions.presenceText(),
    },
    {
     column: 'presenceEmoji',
     editor: EditorType.String,
     emote: EmoteName.Emoji,
     transform: suggestionPresenceEmojiTransform,
     showIf: customBotOnly(en.settings.reasons.customBotOnly),
     label: (t: Translator) => t.settings.fields.presenceEmoji(),
     description: (t: Translator) => t.settings.descriptions.presenceEmoji(),
    },
   ],
  },
  {
   id: SuggestionsGroups.Profile,
   label: (t: Translator) => t.settings.groups.profile(),
   emote: EmoteName.Image,
   fields: [
    {
     column: 'profileNick',
     editor: EditorType.String,
     emote: EmoteName.Author,
     arity: FieldArity.Single,
     virtual: suggestionProfileVirtual(BotProfilePart.Nick),
     label: (t: Translator) => t.settings.fields.profileNick(),
     description: (t: Translator) => t.settings.descriptions.profileNick(),
    },
    {
     column: 'profileAvatar',
     editor: EditorType.String,
     emote: EmoteName.Avatar,
     arity: FieldArity.Single,
     transform: suggestionProfileImageTransform,
     virtual: suggestionProfileVirtual(BotProfilePart.Avatar),
     label: (t: Translator) => t.settings.fields.profileAvatar(),
     description: (t: Translator) => t.settings.descriptions.profileAvatar(),
    },
    {
     column: 'profileBanner',
     editor: EditorType.String,
     emote: EmoteName.Banner,
     arity: FieldArity.Single,
     transform: suggestionProfileImageTransform,
     virtual: suggestionProfileVirtual(BotProfilePart.Banner),
     label: (t: Translator) => t.settings.fields.profileBanner(),
     description: (t: Translator) => t.settings.descriptions.profileBanner(),
    },
    {
     column: 'profileBio',
     editor: EditorType.String,
     emote: EmoteName.Paragraph,
     arity: FieldArity.Single,
     multiline: true,
     virtual: suggestionProfileVirtual(BotProfilePart.Bio),
     label: (t: Translator) => t.settings.fields.profileBio(),
     description: (t: Translator) => t.settings.descriptions.profileBio(),
    },
   ],
  },
 ],
 guide: {
  title: (t: Translator) => t.guide.title(),
  intro: (t: Translator, mention: CommandMention) =>
   t.guide.intro({ command: mention(commandName) }),
  advert: {
   text: (t: Translator) => t.guide.advertText(),
   buttonLabel: (t: Translator) => t.guide.advertButton(),
   emote: EmoteName.Bulb,
  },
  sections: [
   {
    id: SuggestionsGroups.General,
    label: (t: Translator) => t.settings.groups.general(),
    emote: EmoteName.Bulb,
    steps: [
     {
      column: 'channel',
      label: (t: Translator) => t.settings.fields.channel(),
      required: true,
     },
     {
      column: 'active',
      label: (t: Translator) => t.guide.enable(),
      required: true,
     },
     {
      column: 'approverRoles',
      label: (t: Translator) => t.settings.fields.approverRoles(),
     },
    ],
   },
  ],
 },
} satisfies SettingsSchemaDef<
 SuggestionSetting & SuggestionsVirtualColumns,
 Translator
> as unknown as SettingsSchemaDef;

export default settingsSchema;

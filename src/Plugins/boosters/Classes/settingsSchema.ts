import { RoleMode, type BoosterRole, type BoosterRoleSettings } from '@ayako/database';
import { ChannelType } from 'discord-api-types/v10';

import { EmoteName } from '../../../Classes/EmoteName.js';
import {
 MessagePlaceholder,
 renderPlaceholderList,
 withBasePlaceholders,
 withServerPlaceholders,
} from '../../../Util/messagePlaceholders.js';
import { savedDesignField, type SavedDesignColumns } from '../../../Util/savedRef.js';
import { EditorType } from '../../settings/EditorType.js';
import { FieldArity, type SettingsSchemaDef } from '../../settings/SettingsSchema.js';
import type { BoostersTranslator } from '../Plugin.js';

import { BoostersRoute } from './Routes.js';

export enum BoostersGroup {
 Monitoring = 'monitoring',
 Announcements = 'announcements',
 Milestones = 'milestones',
 BoosterRoles = 'boosterroles',
}

export enum BoostersGuideSection {
 Monitoring = 'guide-monitoring',
 Announcement = 'guide-announcement',
 Tiers = 'guide-tiers',
}

export enum BoostersGuideFlag {
 WantsAnnouncement = 1 << 0,
}

type BoostersVirtualColumns = {
 notifDesign: string | null;
 returnDesign: string | null;
 milestoneDesign: string | null;
 levelDesign: string | null;
 dmDesign: string | null;
};

const boostPlaceholders = renderPlaceholderList(
 withBasePlaceholders(
  MessagePlaceholder.Days,
  MessagePlaceholder.Months,
  MessagePlaceholder.Streak,
  MessagePlaceholder.Boosters,
 ),
);

const milestonePlaceholders = renderPlaceholderList(
 withBasePlaceholders(
  MessagePlaceholder.Days,
  MessagePlaceholder.Months,
  MessagePlaceholder.Streak,
  MessagePlaceholder.Boosters,
  MessagePlaceholder.Milestone,
 ),
);

const levelPlaceholders = renderPlaceholderList(
 withServerPlaceholders(MessagePlaceholder.Boosters),
);

const notifChannelTypes = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

const columns = (
 embed: keyof BoosterRoleSettings,
 components: keyof BoosterRoleSettings,
): SavedDesignColumns => ({ embed, components });

export const notifDesignColumns = columns('notifEmbed', 'notifComponents');
export const returnDesignColumns = columns('returnEmbed', 'returnComponents');
export const dmDesignColumns = columns('dmEmbed', 'dmComponents');
export const milestoneDesignColumns = columns('milestoneEmbed', 'milestoneComponents');
export const levelDesignColumns = columns('levelEmbed', 'levelComponents');

const design = (designColumns: SavedDesignColumns) =>
 savedDesignField('boosterRoleSettings', designColumns);

export default {
 table: 'boosterRoleSettings',
 rowKey: 'id',
 multiRow: false,
 title: (t: BoostersTranslator) => t.settings.configTitle(),
 overviewDescription: (t: BoostersTranslator) => t.settings.overviewDescription(),
 rowLabel: (t: BoostersTranslator) => t.settings.rowLabel(),
 rowSummary: (t: BoostersTranslator) => t.settings.rowSummary(),
 groups: [
  {
   id: BoostersGroup.Monitoring,
   label: (t: BoostersTranslator) => t.settings.groups.monitoring(),
   description: (t: BoostersTranslator) => t.settings.sections.monitoring(),
   emote: EmoteName.Boost,
   fields: [
    {
     column: 'active',
     editor: EditorType.Boolean,
     label: (t: BoostersTranslator) => t.base.t.Active(),
     description: (t: BoostersTranslator) => t.settings.descriptions.active(),
     headerToggle: true,
    },
    {
     column: 'logChannels',
     editor: EditorType.Channels,
     arity: FieldArity.Multi,
     channelTypes: notifChannelTypes,
     label: (t: BoostersTranslator) => t.settings.fields.logChannels(),
     description: (t: BoostersTranslator) => t.settings.descriptions.logChannels(),
    },
   ],
  },
  {
   id: BoostersGroup.Announcements,
   label: (t: BoostersTranslator) => t.settings.groups.announcement(),
   description: (t: BoostersTranslator) => t.settings.sections.announcement(),
   emote: EmoteName.ChannelNews,
   fields: [
    {
     column: 'notifChannels',
     editor: EditorType.Channels,
     arity: FieldArity.Multi,
     channelTypes: notifChannelTypes,
     label: (t: BoostersTranslator) => t.settings.fields.notifChannels(),
     description: (t: BoostersTranslator) => t.settings.descriptions.notifChannels(),
    },
    {
     column: 'notification',
     editor: EditorType.Boolean,
     label: (t: BoostersTranslator) => t.settings.fields.notification(),
     description: (t: BoostersTranslator) => t.settings.descriptions.notification(),
    },
    {
     column: 'notifDesign',
     editor: EditorType.SavedDesign,
     emote: EmoteName.Message,
     arity: FieldArity.Single,
     label: (t: BoostersTranslator) => t.settings.fields.notifDesign(),
     description: (t: BoostersTranslator) =>
      t.settings.descriptions.notifDesign({ list: boostPlaceholders }),
     showIf: (row: BoosterRoleSettings) => ({ ok: row.notification }),
     ...design(notifDesignColumns),
    },
    {
     column: 'returning',
     editor: EditorType.Boolean,
     label: (t: BoostersTranslator) => t.settings.fields.returning(),
     description: (t: BoostersTranslator) => t.settings.descriptions.returning(),
    },
    {
     column: 'returnDesign',
     editor: EditorType.SavedDesign,
     emote: EmoteName.Refresh,
     arity: FieldArity.Single,
     label: (t: BoostersTranslator) => t.settings.fields.returnDesign(),
     description: (t: BoostersTranslator) =>
      t.settings.descriptions.returnDesign({ list: boostPlaceholders }),
     showIf: (row: BoosterRoleSettings) => ({ ok: row.returning }),
     ...design(returnDesignColumns),
    },
    {
     column: 'thankDM',
     editor: EditorType.Boolean,
     label: (t: BoostersTranslator) => t.settings.fields.thankDM(),
     description: (t: BoostersTranslator) => t.settings.descriptions.thankDM(),
    },
    {
     column: 'dmDesign',
     editor: EditorType.SavedDesign,
     emote: EmoteName.Dm,
     arity: FieldArity.Single,
     label: (t: BoostersTranslator) => t.settings.fields.dmDesign(),
     description: (t: BoostersTranslator) =>
      t.settings.descriptions.dmDesign({ list: boostPlaceholders }),
     showIf: (row: BoosterRoleSettings) => ({ ok: row.thankDM }),
     ...design(dmDesignColumns),
    },
   ],
  },
  {
   id: BoostersGroup.Milestones,
   label: (t: BoostersTranslator) => t.settings.groups.milestones(),
   description: (t: BoostersTranslator) => t.settings.sections.milestones(),
   emote: EmoteName.Trophy,
   fields: [
    {
     column: 'milestones',
     editor: EditorType.Boolean,
     label: (t: BoostersTranslator) => t.settings.fields.milestones(),
     description: (t: BoostersTranslator) => t.settings.descriptions.milestones(),
    },
    {
     column: 'monthly',
     editor: EditorType.Boolean,
     label: (t: BoostersTranslator) => t.settings.fields.monthly(),
     description: (t: BoostersTranslator) => t.settings.descriptions.monthly(),
    },
    {
     column: 'milestoneDesign',
     editor: EditorType.SavedDesign,
     emote: EmoteName.Trophy,
     arity: FieldArity.Single,
     label: (t: BoostersTranslator) => t.settings.fields.milestoneDesign(),
     description: (t: BoostersTranslator) =>
      t.settings.descriptions.milestoneDesign({ list: milestonePlaceholders }),
     showIf: (row: BoosterRoleSettings) => ({ ok: row.milestones || row.monthly }),
     ...design(milestoneDesignColumns),
    },
    {
     column: 'levelChanges',
     editor: EditorType.Boolean,
     label: (t: BoostersTranslator) => t.settings.fields.levelChanges(),
     description: (t: BoostersTranslator) => t.settings.descriptions.levelChanges(),
    },
    {
     column: 'levelDesign',
     editor: EditorType.SavedDesign,
     emote: EmoteName.Crown,
     arity: FieldArity.Single,
     label: (t: BoostersTranslator) => t.settings.fields.levelDesign(),
     description: (t: BoostersTranslator) =>
      t.settings.descriptions.levelDesign({ list: levelPlaceholders }),
     showIf: (row: BoosterRoleSettings) => ({ ok: row.levelChanges }),
     ...design(levelDesignColumns),
    },
   ],
  },
  {
   id: BoostersGroup.BoosterRoles,
   label: (t: BoostersTranslator) => t.settings.groups.boosterRoles(),
   description: (t: BoostersTranslator) => t.settings.sections.boosterRoles(),
   emote: EmoteName.BoosterRole,
   fields: [
    {
     column: 'roleMode',
     editor: EditorType.RoleMode,
     label: (t: BoostersTranslator) => t.settings.fields.roleMode(),
     options: [
      {
       value: RoleMode.stack,
       label: (t: BoostersTranslator) => t.settings.options.roleMode.stack(),
      },
      {
       value: RoleMode.replace,
       label: (t: BoostersTranslator) => t.settings.options.roleMode.replace(),
      },
     ],
     description: (t: BoostersTranslator) => t.settings.descriptions.roleMode(),
    },
    {
     column: 'runGrace',
     editor: EditorType.Number,
     emote: EmoteName.Timer,
     label: (t: BoostersTranslator) => t.settings.fields.runGrace(),
     description: (t: BoostersTranslator) => t.settings.descriptions.runGrace(),
    },
   ],
   actions: [
    {
     customId: BoostersRoute.Tiers,
     label: (t: BoostersTranslator) => t.settings.actions.tiers(),
     description: (t: BoostersTranslator) => t.settings.actions.tiersDesc(),
     buttonLabel: (t: BoostersTranslator) => t.settings.actions.tiersButton(),
     emote: EmoteName.BoosterRole,
    },
    {
     customId: BoostersRoute.Leaderboard,
     label: (t: BoostersTranslator) => t.settings.actions.leaderboard(),
     description: (t: BoostersTranslator) => t.settings.actions.leaderboardDesc(),
     buttonLabel: (t: BoostersTranslator) => t.settings.actions.leaderboardButton(),
     emote: EmoteName.Podium,
    },
   ],
  },
 ],
 guide: {
  title: (t: BoostersTranslator) => t.guide.title(),
  intro: (t: BoostersTranslator) => t.guide.intro(),
  advert: {
   text: (t: BoostersTranslator) => t.guide.advertText(),
   buttonLabel: (t: BoostersTranslator) => t.guide.advertButton(),
   emote: EmoteName.Boost,
  },
  sections: [
   {
    id: BoostersGuideSection.Monitoring,
    label: (t: BoostersTranslator) => t.settings.groups.monitoring(),
    description: (t: BoostersTranslator) => t.settings.sections.monitoring(),
    emote: EmoteName.Boost,
    steps: [
     {
      column: 'logChannels',
      label: (t: BoostersTranslator) => t.settings.fields.logChannels(),
     },
     {
      column: 'active',
      label: (t: BoostersTranslator) => t.guide.enable(),
      required: true,
     },
    ],
   },
   {
    id: BoostersGuideSection.Announcement,
    label: (t: BoostersTranslator) => t.settings.groups.announcement(),
    description: (t: BoostersTranslator) => t.settings.sections.announcement(),
    emote: EmoteName.ChannelNews,
    gate: {
     flag: BoostersGuideFlag.WantsAnnouncement,
     question: (t: BoostersTranslator) => t.guide.gates.announcement(),
    },
    steps: [
     {
      column: 'notifChannels',
      label: (t: BoostersTranslator) => t.settings.fields.notifChannels(),
      required: true,
     },
     {
      column: 'notifDesign',
      label: (t: BoostersTranslator) => t.settings.fields.notifDesign(),
     },
     {
      column: 'notification',
      label: (t: BoostersTranslator) => t.guide.enableNotification(),
      required: true,
     },
    ],
   },
   {
    id: BoostersGuideSection.Tiers,
    label: (t: BoostersTranslator) => t.settings.groups.boosterRoles(),
    description: (t: BoostersTranslator) =>
     `${t.settings.sections.boosterRoles()}\n-# ${t.settings.sections.tierNote()}\n-# ${t.guide.economyHint()}`,
    emote: EmoteName.Number,
    steps: [
     {
      column: 'roleMode',
      label: (t: BoostersTranslator) => t.settings.fields.roleMode(),
     },
     {
      label: (t: BoostersTranslator) => t.settings.actions.tiers(),
      action: {
       customId: BoostersRoute.Tiers,
       doneIf: async (row: BoosterRoleSettings, ctx) => {
        const rows = await ctx.client.db.client.boosterRole.findMany({
         where: { guild: row.guild },
        });

        return rows.some((tier: BoosterRole) => tier.roles.length > 0);
       },
      },
     },
    ],
   },
  ],
 },
} satisfies SettingsSchemaDef<
 BoosterRoleSettings & BoostersVirtualColumns,
 BoostersTranslator
> as unknown as SettingsSchemaDef;

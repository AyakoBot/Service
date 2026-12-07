import type { TicketPanel } from '@ayako/database';
import { ChannelType } from 'discord-api-types/v10';

import { EmoteName } from '../../../Classes/EmoteName.js';
import { EditorType } from '../../settings/EditorType.js';
import {
 FieldArity,
 type OptionsResolver,
 type SettingsFieldVirtual,
 type SettingsSchemaDef,
 type ShowIfResult,
} from '../../settings/SettingsSchema.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import type TicketPlugin from '../Plugin.js';
import type { TicketTranslator } from '../Plugin.js';
import { kindOptionLabel } from '../Util/systemLabel.js';

const kindOptions: OptionsResolver = async (ctx) => {
 const t = await (ctx.plugin as TicketPlugin).t(ctx.guildId);
 const kinds = await ctx.client.db.client.ticketSetting.findMany({
  where: { guild: ctx.guildId },
 });

 return kinds.map((kind) => ({ label: kindOptionLabel(t, kind), value: String(kind.id) }));
};

const kindIds: SettingsFieldVirtual<TicketPanel> = {
 read: async (row) => row.kinds.map(String),
 write: async (value, row, ctx) => {
  await ctx.client.db.client.ticketPanel.updateMany({
   where: { id: row.id, guild: ctx.guildId },
   data: { kinds: value as string[] },
  });

  return { ok: true };
 },
};

const hasKinds = (value: unknown): ShowIfResult => ({
 ok: Array.isArray(value) && value.length > 0,
 reason: en.panel.errors.kindsRequired,
});

const panelsSchema: SettingsSchemaDef = {
 table: 'ticketPanel',
 rowKey: 'id',
 multiRow: true,
 title: (t: TicketTranslator) => t.panel.editorTitle(),
 rowLabel: (_t: TicketTranslator, row: TicketPanel) =>
  row.channel ? `<#${row.channel}>` : `#${row.id}`,
 groups: [
  {
   id: 'panel',
   label: (t: TicketTranslator) => t.panel.editorTitle(),
   fields: [
    {
     column: 'channel',
     editor: EditorType.Channel,
     emote: EmoteName.ChannelText,
     arity: FieldArity.Single,
     channelTypes: [
      ChannelType.GuildText,
      ChannelType.GuildAnnouncement,
      ChannelType.GuildForum,
      ChannelType.GuildMedia,
     ],
     label: (t: TicketTranslator) => t.panel.fields.channel(),
    },
    {
     column: 'kinds',
     editor: EditorType.TicketPanelKinds,
     emote: EmoteName.Ticket,
     arity: FieldArity.Multi,
     options: kindOptions,
     virtual: kindIds,
     validate: hasKinds,
     label: (t: TicketTranslator) => t.panel.fields.kinds(),
     description: (t: TicketTranslator) => t.panel.fields.kindsHint(),
    },
   ],
  },
 ],
} satisfies SettingsSchemaDef<TicketPanel, TicketTranslator>;

export default panelsSchema;

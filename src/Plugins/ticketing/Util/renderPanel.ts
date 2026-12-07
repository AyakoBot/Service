import { RequestHandlerError } from '@ayako/api';
import type { TicketPanel as TicketPanelRow, TicketSetting } from '@ayako/database';
import {
 ActionRowBuilder,
 ButtonBuilder,
 EmbedBuilder,
 StringSelectMenuBuilder,
 StringSelectMenuOptionBuilder,
} from '@discordjs/builders';
import {
 ButtonStyle,
 ChannelFlags,
 ChannelType,
 ThreadAutoArchiveDuration,
 type APIEmbed,
 type APIMessageTopLevelComponent,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import { Colors } from '../../../Types/index.js';
import interpolate from '../../../Util/interpolate.js';
import { serverVars } from '../../../Util/placeholderVars.js';
import { TicketRoute } from '../Classes/Routes.js';
import TicketPanel from '../Classes/TicketPanel.js';
import type TicketPlugin from '../Plugin.js';

export const buttonLimit = 5;
export const forumChannelTypes: ChannelType[] = [ChannelType.GuildForum, ChannelType.GuildMedia];

const kindLabel = (settings: TicketSetting, fallback: string) =>
 (settings.panelButtonLabel || fallback).slice(0, 80);

const defaultEmbed = (description: string) =>
 new EmbedBuilder().setDescription(description).setColor(Colors.Info);

export const buildHubPayload = async function (
 this: TicketPlugin,
 panel: TicketPanelRow,
 kinds: TicketSetting[],
) {
 const t = await this.t(panel.guild);

 const vars = await serverVars.call(this, panel.guild);
 const embed = panel.embed
  ? interpolate(panel.embed as APIEmbed, vars)
  : defaultEmbed(t.panel.hubDesc()).toJSON();

 const components: APIMessageTopLevelComponent[] = [];

 if (kinds.length <= buttonLimit) {
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
   kinds.map((kind) =>
    new ButtonBuilder()
     .setStyle(ButtonStyle.Primary)
     .setCustomId(this.getRoute(TicketRoute.Create, kind.id))
     .setLabel(kindLabel(kind, t.startTicket())),
   ),
  );
  components.push(row.toJSON() as unknown as APIMessageTopLevelComponent);
 } else {
  const select = new StringSelectMenuBuilder()
   .setCustomId(this.getRoute(TicketRoute.PanelPick, panel.id))
   .setPlaceholder(t.panel.pickKind())
   .addOptions(
    kinds
     .slice(0, 25)
     .map((kind) =>
      new StringSelectMenuOptionBuilder()
       .setLabel(kindLabel(kind, t.startTicket()))
       .setValue(String(kind.id)),
     ),
   );
  const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);
  components.push(row.toJSON() as unknown as APIMessageTopLevelComponent);
 }

 return new MessagePayload(this.client, { origin: this.name, reason: 'Multi-kind ticket panel' })
  .setEmbeds([embed])
  .setComponents(components);
};

const forumPostOrEdit = async function (
 this: TicketPlugin,
 guildId: string,
 channelId: string,
 currentMessage: string | null,
 payload: MessagePayload,
 postName: string,
): Promise<string | null> {
 const api = await this.getAPI(guildId);

 if (currentMessage) {
  await api.channels.edit(
   currentMessage,
   { archived: false },
   { origin: this.name, reason: 'Reviving ticket panel post' },
  );
  const edited = await payload
   .edit(currentMessage, currentMessage, guildId, api)
   .catch((error: Error) => {
    this.nonFatalError(error, 'renderPanel.editForumPost');
    return null;
   });
  if (edited && !(edited instanceof RequestHandlerError)) return currentMessage;
 }

 const thread = await api.channels.createForumThread(
  channelId,
  {
   name: postName,
   auto_archive_duration: ThreadAutoArchiveDuration.OneWeek,
   message: payload.getAPIPayload(),
  },
  { origin: this.name, reason: 'Posting ticket panel as forum post' },
 );
 if (thread instanceof RequestHandlerError) {
  this.nonFatalError(
   new Error('Failed to create the ticket panel forum post', { cause: thread }),
   'renderPanel.forumPost',
  );
  return null;
 }

 const pinned = await api.channels.edit(
  thread.id,
  { flags: ChannelFlags.Pinned },
  { origin: this.name, reason: 'Pinning ticket panel post' },
 );
 if (pinned instanceof RequestHandlerError) {
  this.nonFatalError(
   new Error('Failed to pin the ticket panel forum post', { cause: pinned }),
   'renderPanel.pinForumPost',
  );
 }

 return thread.id;
};

const postOrEdit = async function (
 this: TicketPlugin,
 guildId: string,
 channelId: string,
 currentMessage: string | null,
 payload: MessagePayload,
 postName: string,
): Promise<string | null> {
 const channel = await this.client.cache.channels.get(channelId);
 if (channel && forumChannelTypes.includes(channel.type)) {
  return forumPostOrEdit.call(this, guildId, channelId, currentMessage, payload, postName);
 }

 const api = await this.getAPI(guildId);

 if (currentMessage) {
  const edited = await payload
   .edit(channelId, currentMessage, guildId, api)
   .catch((error: Error) => {
    this.nonFatalError(error, 'renderPanel.edit');
    return null;
   });
  if (edited && !(edited instanceof RequestHandlerError)) return currentMessage;
 }

 const sent = await payload
  .setAPI(api)
  .setSendTo([{ channel: channelId, guildId }])
  .send()
  .then((messages) => messages[0])
  .catch((error: Error) => {
   this.nonFatalError(error, 'renderPanel.send');
   return undefined;
  });

 return sent && 'id' in sent ? sent.id : null;
};

export const activePanelKinds = function (
 this: TicketPlugin,
 panel: TicketPanelRow,
): Promise<TicketSetting[]> {
 return this.client.db.client.ticketSetting.findMany({
  where: { id: { in: panel.kinds.map((k) => String(k)) }, guild: panel.guild, active: true },
 });
};

export const renderHubPanel = async function (
 this: TicketPlugin,
 panel: TicketPanelRow,
): Promise<string | null> {
 if (!panel.channel) return null;

 const kinds = await activePanelKinds.call(this, panel);
 if (!kinds.length) return null;

 const t = await this.t(panel.guild);
 const postName = ((panel.embed as APIEmbed | null)?.title || t.panel.forumPostName()).slice(
  0,
  100,
 );

 const payload = await buildHubPayload.call(this, panel, kinds);
 const messageId = await postOrEdit.call(
  this,
  panel.guild,
  panel.channel,
  panel.message,
  payload,
  postName,
 );

 if (messageId && messageId !== panel.message) {
  await new TicketPanel(this.client, panel.guild, String(panel.id))
   .setMessage(messageId)
   .catch((error: Error) => this.nonFatalError(error, 'renderHubPanel.persist'));
 }

 return messageId;
};

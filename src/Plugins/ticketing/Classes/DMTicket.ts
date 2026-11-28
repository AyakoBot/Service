import { RequestHandlerError, type API } from '@ayako/api';
import { TicketState, TicketType } from '@ayako/database';
import type { Ticket, TicketSetting } from '@ayako/database';
import { LogLevel, type RChannel, type RMessage, type RThread } from '@ayako/utility';
import { ActionRowBuilder, ButtonBuilder, EmbedBuilder } from '@discordjs/builders';
import {
 ButtonStyle,
 InteractionType,
 MessageFlags,
 RESTJSONErrorCodes,
 type APIMessage,
 type APIMessageComponentInteraction,
 type APIModalSubmitInteraction,
 type APIMessageTopLevelComponent,
} from 'discord-api-types/v10';

import { MessagePayload } from '../../../Classes/abstracts/MessagePayload.js';
import type Client from '../../../Classes/Client.js';
import constants from '../../../Classes/Constants.js';
import { Colors } from '../../../Types/index.js';
import { isErrorCode } from '../../../Util/sentinel.js';
import TicketPlugin from '../Plugin.js';
import replyFailure from '../Util/replyFailure.js';
import { settingsBotId } from '../Util/resolveDmBotApi.js';

import type { SurfaceState } from './BaseTicket.js';
import BaseTicket from './BaseTicket.js';
import { LogType } from './BaseTicketLogger.js';
import type ChannelTicket from './ChannelTicket.js';
import type { TicketInteraction } from './ChannelTicket.js';
import DmToChannelTicket from './DmToChannelTicket.js';
import DmToThreadTicket from './DmToThreadTicket.js';
import { DMTicketErrors } from './Enums.js';
import { TicketRoute } from './Routes.js';

const intakeLookbackLimit = 10;
const intakeLookbackMs = 60 * 60 * 1000;

const failedWith = (result: unknown, code: RESTJSONErrorCodes) =>
 result instanceof RequestHandlerError && isErrorCode(result, code);

/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-explicit-any */
type AbstractCtor<T = {}> = new (...args: any[]) => T;
/* eslint-enable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-explicit-any */

// eslint-disable-next-line func-style, @typescript-eslint/naming-convention
export function DMTicketMixin<TBase extends AbstractCtor<ChannelTicket>>(Base: TBase) {
 abstract class DMTicket extends Base {
  async handleMissingDm(cmd?: TicketInteraction): Promise<boolean> {
   const ticket = await this.getTicket();
   if (ticket.starterDm) return false;
   if (await this.isClosed()) return false;

   const t = await this.plugin.t(ticket.settings.guild);
   const note = t.forceOpen.dmClosedNote();

   const payload = new MessagePayload(this.client, {
    origin: DMTicket.name,
    reason: 'Reporting a failed ticket DM',
   }).setContent(ticket.claimer ? `<@${ticket.claimer}> ${note}` : note);

   if (ticket.claimer) payload.setAllowedMentionsUsers([ticket.claimer]);

   await this.sendMessage(payload).catch((error: Error) =>
    this.plugin.nonFatalError(error, 'handleMissingDm'),
   );

   if (cmd) {
    await this.ackEphemeral(cmd, () => note).catch((error: Error) =>
     this.plugin.nonFatalError(error, 'handleMissingDm'),
    );
   }

   await this.autoClose({ reason: note, heading: t.forceOpen.closedUnreachable() }).catch(
    (error: Error) => this.plugin.nonFatalError(error, 'handleMissingDm'),
   );

   return true;
  }

  async relayIntake(cmd?: TicketInteraction): Promise<void> {
   if (!cmd || cmd.guild_id || cmd.type !== InteractionType.MessageComponent) return;

   const ticket = await this.getTicket();
   if (!ticket.dm || cmd.channel.id !== ticket.dm) return;

   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);
   const fetched = await api.channels.getDirectMessages(
    ticket.dm,
    { before: cmd.message.id, limit: intakeLookbackLimit },
    { origin: DMTicket.name, reason: 'Relaying the intake message into the ticket' },
   );
   if (!fetched || fetched instanceof RequestHandlerError) return;

   const floor = Date.now() - intakeLookbackMs;
   const intake: APIMessage[] = [];

   for (const message of fetched) {
    if (message.author.id !== ticket.user) break;
    if (new Date(message.timestamp).getTime() < floor) break;

    intake.unshift(message);
   }

   for (const message of intake) {
    const rMsg = this.client.cache.messages.apiToR(message, '@me');
    if (rMsg) await this.messageSent(rMsg);
   }
  }

  static async findTicketByDMChannelId(
   client: Client,
   channelId: string,
  ): Promise<BaseTicket | null> {
   const entry = await client.db.client.ticket.findFirst({
    where: { dm: channelId },
    include: { settings: true },
   });
   if (!entry) return null;

   const ticketPlugin = client.plugins.find((p) => p instanceof TicketPlugin) as TicketPlugin;
   if (!ticketPlugin) throw new Error(DMTicketErrors.ticketPluginNotFound);

   switch (entry.settings.type) {
    case TicketType.dmToChannel:
     return new DmToChannelTicket(client, String(entry.id), ticketPlugin);

    case TicketType.dmToThread:
     return new DmToThreadTicket(client, String(entry.id), ticketPlugin);

    default:
     throw new Error(DMTicketErrors.unknownTicketType, { cause: entry.settings.type });
   }
  }

  async replyMessage(
   cmd: TicketInteraction,
   payload: MessagePayload,
   errorCode: (typeof DMTicketErrors)[keyof typeof DMTicketErrors],
  ) {
   const modify = await payload.reply(cmd);

   if (modify instanceof RequestHandlerError) {
    this.plugin.nonFatalError(new Error(errorCode, { cause: modify }), this.replyMessage.name);
   }

   return modify;
  }

  async forwardToDmChannel(payload: MessagePayload) {
   this.plugin.logger.logLocation(LogLevel.debug);

   const ticket = await this.getTicket();
   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);

   if (!ticket.dm) return null;

   const send = await api.channels.createDirectMessage(ticket.dm, payload.getAPIPayload(), {
    origin: DMTicket.name,
    reason: 'Forwarding message to ticket DM channel',
   });

   if (!send || send instanceof RequestHandlerError) {
    throw new Error(DMTicketErrors.couldntSendDm, { cause: send });
   }
   return send;
  }

  async relayToDm(payload: MessagePayload): Promise<APIMessage | null> {
   const ticket = await this.getTicket();
   if (ticket.opener) return null;

   return this.forwardToDmChannel(payload).catch(() => null);
  }

  async getLeaveConfirmationPayload() {
   const ticket = await this.getTicket();
   const t = await this.plugin.t(ticket.settings.guild);

   return new MessagePayload(this.client, {
    origin: DmToChannelTicket.name,
    reason: 'Generating leave confirmation payload',
   }).setEmbeds([new EmbedBuilder().setDescription(t.leaveSure()).setColor(Colors.Warning)]);
  }

  async leave(cmd: APIMessageComponentInteraction) {
   this.plugin.logger.logLocation(LogLevel.silly);
   if (cmd.message.embeds.length) {
    await this.leaveSure(cmd);
    return;
   }

   const payload = await this.getLeaveConfirmationPayload();
   payload.update(cmd);
  }

  async setDbEntryLeft() {
   const { count } = await this.client.db.client.ticket.updateMany({
    where: { id: this.id, dm: { not: null } },
    data: { dm: null },
   });
   await this.refreshDbTicket();

   return count === 1;
  }

  async markLeft() {
   const ticket = await this.getTicket();
   const t = await this.plugin.t(ticket.settings.guild);

   if (!(await this.setDbEntryLeft())) return;

   await this.sendMessage(await this.getLeavePayload(t.ticketLeft())).catch((error: Error) =>
    this.plugin.nonFatalError(error, this.markLeft.name),
   );
   await this.handleBaseLog({ type: LogType.TicketLeft, data: { userId: ticket.user } });
   await this.renameLeftChannel();
   await this.refreshSurface();
  }

  async releaseIfUserLeft() {
   const ticket = await this.getTicket();
   if (!ticket.dm || ticket.opener) return false;

   const { guild, botToken } = ticket.settings;
   const api = await this.plugin.getAPI(guild, botToken);
   const meta = { origin: DMTicket.name, reason: 'Checking whether the ticket user left' };

   const member = await api.guilds.getMember(guild, ticket.user, { ...meta, silent: true });
   if (!failedWith(member, RESTJSONErrorCodes.UnknownMember)) return false;

   const ban = await api.guilds.getMemberBan(guild, ticket.user, meta);
   if (!(ban instanceof RequestHandlerError)) return false;

   const t = await this.plugin.t(guild);

   await this.client.cache.members.del(guild, ticket.user);
   await this.forwardToDmChannel(await this.getLeavePayload(t.leftTicket())).catch((error: Error) =>
    this.plugin.nonFatalError(error, this.releaseIfUserLeft.name),
   );
   await this.editInitialMessage(this.getLeaveUpdatePayload());
   await this.unpinMessage();
   await this.markLeft();

   return true;
  }

  async revokeChannelAccess() {
   return [];
  }

  async grantChannelAccess() {
   return;
  }

  async staffThreadParentId(): Promise<string | null> {
   return null;
  }

  async pinMessage(message: APIMessage) {
   this.plugin.logger.logLocation(LogLevel.silly);

   const ticket = await this.getTicket();
   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);

   const pin = await api.channels.pinDirectMessage(message.channel_id, message.id, {
    origin: DMTicket.name,
    reason: 'Pinning initial ticket message',
   });

   if (!pin) return;

   this.plugin.nonFatalError(pin || new Error(), this.pinMessage.name);
  }

  async leaveSure(cmd: APIMessageComponentInteraction) {
   const ticket = await this.getTicket();
   const t = await this.plugin.t(ticket.settings.guild);

   await this.forwardToDmChannel(await this.getLeavePayload(t.leftTicket())).catch((error: Error) =>
    this.plugin.nonFatalError(error, this.leaveSure.name),
   );
   await this.unpinMessage();
   await this.updateMessage(cmd, this.getLeaveUpdatePayload());
   await this.markLeft();
  }

  async renameLeftChannel() {
   const ticket = await this.getTicket();
   const t = await this.plugin.t(ticket.settings.guild);
   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);

   const renamed = await api.channels.edit(
    ticket.channel,
    { name: await this.creatorChannelName({ state: t.closedByUser() }) },
    { origin: DMTicket.name, reason: 'Renaming ticket channel after user left' },
   );
   if (renamed instanceof RequestHandlerError) {
    this.plugin.nonFatalError(renamed, this.renameLeftChannel.name);
   }
  }

  getLeaveUpdatePayload() {
   return new MessagePayload(this.client, {
    origin: this.plugin.name,
    reason: 'Generating leave update payload',
   })
    .setEmbeds([])
    .setComponents([]);
  }

  async updateMessage(cmd: APIMessageComponentInteraction, payload: MessagePayload) {
   const ticket = await this.getTicket();
   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);
   const modify = await api.interactions.updateMessage(cmd.id, cmd.token, payload.getAPIPayload(), {
    origin: DMTicket.name,
    reason: 'Updating message after leaving ticket',
   });

   if (modify instanceof RequestHandlerError) {
    this.plugin.nonFatalError(modify, this.updateMessage.name);
   }
  }

  async getLeavePayload(text: string) {
   const ticket = await this.getTicket();
   const t = await this.plugin.t(ticket.settings.guild);
   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);
   const emotes = this.client.emojis.for(api);
   const user = await this.client.cache.users.get(ticket.user);

   return new MessagePayload(this.client, {
    origin: DMTicket.name,
    reason: 'User left ticket',
   }).setEmbeds([
    new EmbedBuilder()
     .setAuthor({
      name: user?.username || t.base.t.unknownUser(),
      iconURL: user ? user.avatar_url || '' : '',
     })
     .setColor(Colors.Warning)
     .setDescription(`${constants.formatters.getEmote(emotes.crossWithBackground)}: ${text}`),
   ]);
  }

  async unpinMessage() {
   this.plugin.logger.logLocation(LogLevel.silly);

   const ticket = await this.getTicket();
   if (!ticket.starterDm || !ticket.dm) return;
   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);

   const unpin = await api.channels.unpinDirectMessage(ticket.dm, ticket.starterDm, {
    origin: DMTicket.name,
    reason: 'Unpinning leave confirmation message',
   });

   if (!(unpin instanceof RequestHandlerError)) return;

   this.plugin.nonFatalError(unpin, this.unpinMessage.name);
  }

  async getInitPayload(
   _mentionUser: boolean,
   staffThreadId?: string | null,
   stateOverride?: SurfaceState,
  ) {
   return super.getInitPayload(false, staffThreadId, stateOverride);
  }

  async getInitDmPayload() {
   const ticket = await this.getTicket();
   const t = await this.plugin.t(ticket.settings.guild);

   const guild = await this.client.cache.guilds.get(ticket.settings.guild);
   const buttons = new ActionRowBuilder().setComponents(
    new ButtonBuilder()
     .setCustomId(this.plugin.getRoute(TicketRoute.Leave))
     .setLabel(t.leaveTicket())
     .setStyle(ButtonStyle.Danger),
   );

   if (ticket.opener) {
    buttons.addComponents(
     new ButtonBuilder()
      .setCustomId(this.plugin.getRoute(TicketRoute.ForceBlock))
      .setLabel(t.forceOpen.blockButton())
      .setStyle(ButtonStyle.Secondary),
    );
   }

   return new MessagePayload(this.client, {
    origin: DMTicket.name,
    reason: 'Sending initial message in DM for ticket',
   })
    .setContent(
     ticket.opener
      ? t.forceOpen.openedDm({ guild: guild?.name || ticket.settings.guild })
      : t.startChatting(),
    )
    .setComponents([buttons.toJSON() as APIMessageTopLevelComponent]);
  }

  async setStarterDm(msgId: string | null): Promise<Ticket & { settings: TicketSetting }> {
   this.plugin.logger.logLocation(LogLevel.silly);
   this.dbTicket = await this.client.db.client.ticket.update({
    where: { id: this.id },
    data: { starterDm: msgId },
    include: { settings: true },
   });

   return this.dbTicket;
  }

  async unpinStartMessage() {
   const ticket = await this.getTicket();
   if (!ticket.starterDm || !ticket.dm) {
    this.plugin.logger.logLocation(LogLevel.silly);
    return;
   }

   this.plugin.logger.logLocation(LogLevel.silly);
   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);
   const unpin = await api.channels.unpinDirectMessage(ticket.dm, ticket.starterDm, {
    origin: DMTicket.name,
    reason: 'Unpinning starter DM message',
   });

   if (!(unpin instanceof RequestHandlerError)) return;

   this.plugin.nonFatalError(unpin, this.unpinStartMessage.name);
   return unpin;
  }

  async getCloseDmPayload(reason?: string, closerId?: string) {
   const ticket = await this.getTicket();
   const t = await this.plugin.t(ticket.settings.guild);
   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);
   const emotes = this.client.emojis.for(api);

   const fallback = { name: t.SupportTeam(), emote: emotes.tools };
   const author = closerId ? await this.mirrorAuthor(true, closerId) : fallback;
   const iconUrl =
    closerId && !ticket.settings.anonymousRelay
     ? await this.mirrorImage(true, closerId)
     : author.emote
       ? constants.formatters.getEmoteUrl(author.emote)
       : undefined;

   return new MessagePayload(this.client, {
    origin: this.getCloseDmPayload.name,
    reason: 'Generating close DM payload',
   }).setEmbeds([
    {
     author: {
      name: author.name,
      icon_url: iconUrl,
     },
     description: t.hasClosedThreadRelay(),
     color: Colors.Warning,
     ...(reason ? { fields: [{ name: t.base.t.Reason(), value: reason }] } : {}),
    },
   ]);
  }

  async assertCanCreate(
   dbOpts: { settingsId: string; userId: string; opener?: string },
   createOpts: { userId: string; roleIds: string[] },
  ) {
   await super.assertCanCreate(dbOpts, createOpts);

   const settings = await this.getTicketSettings(dbOpts.settingsId);
   const botId = settingsBotId.call(this.plugin, settings);
   if (await this.hasDmTicket(dbOpts.userId, botId)) {
    throw new Error(DMTicketErrors.create_UserAlreadyInDmTicket);
   }
  }

  async hasDmTicket(userId: string, botId: string | null) {
   this.plugin.logger.logLocation(LogLevel.silly);

   const existing = await this.client.db.client.ticket.findMany({
    where: {
     user: userId,
     dm: { not: null },
     state: { in: [TicketState.opened, TicketState.claimed] },
    },
    include: { settings: true },
   });

   return existing.some((entry) => settingsBotId.call(this.plugin, entry.settings) === botId);
  }

  async createChannel(api: API, username: string, settingsId: string) {
   this.plugin.logger.logLocation(LogLevel.silly);

   await this.setDmChannel();
   const superCreate = await super.createChannel(api, username, settingsId);

   const dmMessage = await this.forwardToDmChannel(await this.getInitDmPayload()).catch(() => null);

   if (dmMessage) {
    await this.setStarterDm(dmMessage.id);
    await this.pinMessage(dmMessage);
   }

   return superCreate;
  }

  async closeChannel(api: API, channel: RChannel | RThread, statusPrefix?: string) {
   this.plugin.logger.logLocation(LogLevel.silly);

   const superClose = await super.closeChannel(api, channel, statusPrefix);
   await this.unpinStartMessage();

   return superClose;
  }

  async setDmChannel() {
   const ticket = await this.getTicket();
   if (ticket.dm) return;

   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);
   const dmChannel = await api.users.createDM(ticket.user, {
    origin: this.plugin.name,
    reason: 'Creating DM channel for ticket',
   });

   if (!dmChannel || dmChannel instanceof RequestHandlerError) {
    throw new Error(DMTicketErrors.create_CantCreateDMChannel, { cause: dmChannel });
   }

   this.dbTicket = await this.client.db.client.ticket.update({
    where: { id: ticket.id },
    data: { dm: dmChannel.id },
    include: { settings: true },
   });
  }

  async *close(data: { userId: string; cmd?: APIModalSubmitInteraction; reason?: string }) {
   const superClose = yield* super.close(data);

   await this.forwardToDmChannel(await this.getCloseDmPayload(data.reason, data.userId)).catch(
    (error: Error) => this.plugin.nonFatalError(error, 'close'),
   );

   const initialMessage = await this.editInitialMessage(this.getLeaveUpdatePayload());
   if (initialMessage) await this.unpinMessage();

   await this.setDbEntryLeft();

   return superClose;
  }

  async autoClose({ reason, heading }: { reason?: string; heading?: string }): Promise<this> {
   await super
    .autoClose({ reason, heading })
    .catch((error: Error) => this.plugin.nonFatalError(error, 'autoClose'));

   const ticket = await this.getTicket();

   if (ticket.starterDm) {
    await this.forwardToDmChannel(await this.getCloseDmPayload(reason)).catch((error: Error) =>
     this.plugin.nonFatalError(error, 'autoClose'),
    );

    const initialMessage = await this.editInitialMessage(this.getLeaveUpdatePayload());
    if (initialMessage) await this.unpinMessage();
   }

   await this.setDbEntryLeft();

   return this;
  }

  async editInitialMessage(payload: MessagePayload) {
   const ticket = await this.getTicket();
   if (!ticket.starterDm || !ticket.dm) return;

   const api = await this.plugin.getAPI(ticket.settings.guild, ticket.settings.botToken);
   const modify = await api.channels.editDirectMessage(
    ticket.dm,
    ticket.starterDm,
    payload.getAPIPayload(),
    {
     origin: DMTicket.name,
     reason: 'Editing initial message after ticket closed',
    },
   );

   if (!modify || modify instanceof RequestHandlerError) {
    this.plugin.nonFatalError(
     modify || new Error(DMTicketErrors.close_CantEditInitMessage),
     this.editInitialMessage.name,
    );

    return null;
   }

   return modify;
  }

  async getMessageUrl() {
   this.plugin.logger.logLocation(LogLevel.silly);

   const ticket = await this.getTicket();
   if (!ticket.dm || !ticket.starterDm) {
    throw new Error(DMTicketErrors.create_CantGenerateMessageUrlNoDm);
   }

   return constants.formatters.msgURL(ticket.settings.guild, ticket.dm, ticket.starterDm);
  }

  async messageSent(msg: RMessage, internal: boolean = false) {
   if (internal) return super.messageSent(msg, true);

   const ticket = await this.getTicket();

   if (ticket.dm === msg.channel_id) {
    await super.messageSent(msg);
    await this.setLastMessage();
    await this.react(msg);
    return;
   }

   if (ticket.channel === msg.channel_id) return this.staffReply(msg);

   if (!(await this.startsWithPrefix(msg.content))) {
    await this.forwardToTicketChannel(msg);
    await this.setLastMessage();
    return BaseTicket.prototype.messageSent.call(this, msg);
   }
   await this.cloneToDm(msg);
   await this.setLastMessage();

   return super.messageSent(msg);
  }

  async propagateEdit(msg: RMessage) {
   const ticket = await this.getTicket();
   const { sendMessagePrefixes } = ticket.settings;

   if (msg.channel_id !== ticket.channel || !sendMessagePrefixes.length) {
    return super.propagateEdit(msg);
   }

   const mirror = await this.findMirror(msg.id);
   const hasPrefix = await this.startsWithPrefix(msg.content);

   if (mirror && hasPrefix) {
    await this.editMirror(mirror, {
     ...msg,
     content: this.removeSendMessagePrefixes(msg.content, sendMessagePrefixes),
    });
    this.messageEdited(msg, false, true);
    return;
   }

   if (mirror && !hasPrefix) {
    await this.deleteMirror(mirror);
    await this.unreact(msg);
    this.messageEdited(msg, false, true);
    return;
   }

   this.messageEdited(msg, true, false);
  }

  async staffReply(msg: RMessage) {
   const ticket = await this.getTicket();
   const { sendMessagePrefixes } = ticket.settings;
   const relay = !sendMessagePrefixes.length || (await this.startsWithPrefix(msg.content));
   if (!relay) {
    if (msg.channel_id !== ticket.channel) await this.mirrorInternalToChannel(msg);
    return BaseTicket.prototype.messageSent.call(this, msg, true);
   }

   msg.content = this.removeSendMessagePrefixes(msg.content, sendMessagePrefixes);
   const sent = await this.cloneToDm(msg);
   if (sent) await this.react(msg);
   else if (ticket.dm) {
    const t = await this.plugin.t(ticket.settings.guild);
    await replyFailure.call(this.plugin, ticket.settings, msg, t.errors.couldntSendDm());
   }
   await this.setLastMessage();
   return BaseTicket.prototype.messageSent.call(this, msg, !sent);
  }

  async mirrorInternalToChannel(msg: RMessage) {
   const container = await this.buildInternalNoteContainer(msg, msg.author_id, true);

   await this.sendMessage(
    new MessagePayload(this.client, {
     origin: DMTicket.name,
     reason: 'Mirroring internal note to ticket channel',
    })
     .setComponents([container.toJSON()])
     .setFlags(MessageFlags.IsComponentsV2),
   ).catch((error: Error) => this.plugin.nonFatalError(error, this.mirrorInternalToChannel.name));
  }

  async cloneToDm(msg: RMessage) {
   const container = this.buildMirrorContainer(
    msg,
    await this.mirrorAuthor(true, msg.author_id),
    await this.mirrorImage(true, msg.author_id),
    await this.forwardLabels(msg, true),
   );

   const sent = await this.forwardToDmChannel(
    new MessagePayload(this.client, {
     origin: DMTicket.name,
     reason: 'Forwarding message from ticket channel to DM',
    })
     .setComponents([container.toJSON()])
     .setFlags(MessageFlags.IsComponentsV2),
   ).catch(async (error: Error) => {
    this.plugin.nonFatalError(error, this.cloneToDm.name);

    const unreachable = RESTJSONErrorCodes.CannotSendMessagesToThisUserDueToHavingNoMutualGuilds;
    if (failedWith(error.cause, unreachable)) {
     await this.markLeft().catch((leftError: Error) =>
      this.plugin.nonFatalError(leftError, this.markLeft.name),
     );
    }

    return null;
   });

   if (sent) await this.claimOnReply(msg.author_id);

   return !!sent;
  }
 }

 return DMTicket;
}

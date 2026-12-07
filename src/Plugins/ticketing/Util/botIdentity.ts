import { TicketState, type TicketSetting } from '@ayako/database';
import { decrypt, getBotIdFromToken } from '@ayako/utility';

import {
 assertDashboardAccess,
 type ActionCard,
 type ActionResult,
} from '../../../Util/dashboardAccess.js';
import { BridgeError } from '../../settings/Util/bridgeGuard.js';
import type TicketPlugin from '../Plugin.js';
import type { TicketTranslator } from '../Plugin.js';

const rowIdPattern = /^\d{1,20}$/;

export const isRowId = (id: unknown): id is string =>
 typeof id === 'string' && rowIdPattern.test(id);

export const assertRowIds = (...ids: unknown[]): void => {
 if (!ids.every(isRowId)) throw new BridgeError(400, 'Invalid request');
};

export const ticketSystemOf = async function (
 this: TicketPlugin,
 guildId: string,
 settingsId: string,
): Promise<TicketSetting | null> {
 if (!isRowId(settingsId)) return null;

 return this.client.db.client.ticketSetting.findFirst({
  where: { id: settingsId, guild: guildId },
 });
};

export const botInviteUrl = function (this: TicketPlugin, cipher: string): string | null {
 let botId: string;
 try {
  botId = getBotIdFromToken(decrypt(cipher));
 } catch (error) {
  this.nonFatalError(error as Error, `${this.name} inviteBot botId`);
  return null;
 }

 return `https://discord.com/oauth2/authorize?client_id=${botId}&permissions=${this.customBotPerms.toString()}&scope=bot+applications.commands`;
};

export const strandedDmTickets = function (
 this: TicketPlugin,
 settingsId: string,
): Promise<number> {
 return this.client.db.client.ticket.count({
  where: {
   settingsId,
   dm: { not: null },
   state: { in: [TicketState.opened, TicketState.claimed] },
  },
 });
};

export const clearSystemToken = async function (
 this: TicketPlugin,
 guildId: string,
 settingsId: string,
): Promise<void> {
 await this.client.db.client.ticketSetting.updateMany({
  where: { id: settingsId, guild: guildId },
  data: { botToken: null },
 });
 this.invalidateGuildAPI(guildId);
 this.reconcileSatellites();
};

export const dashboardSystem = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
): Promise<{ t: TicketTranslator; row: TicketSetting }> {
 assertRowIds(settingsId);
 await assertDashboardAccess.call(this, guildId, userId);

 const t = await this.t(guildId);
 const row = await ticketSystemOf.call(this, guildId, settingsId);
 if (!row) throw new BridgeError(404, 'Unknown row', undefined, t.base.t.refusals.unknownRow());

 return { t, row };
};

export const botInviteLink = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
): Promise<{ url: string }> {
 const { t, row } = await dashboardSystem.call(this, guildId, userId, settingsId);
 if (!row.botToken) {
  throw new BridgeError(409, 'No bot token', undefined, t.settings.inviteBotNoToken());
 }

 const url = botInviteUrl.call(this, row.botToken);
 if (!url) throw new BridgeError(422, 'Invalid bot token', undefined, t.botToken.invalid());

 return { url };
};

const clearCard = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
) {
 const { t, row } = await dashboardSystem.call(this, guildId, userId, settingsId);
 if (!row.botToken) {
  throw new BridgeError(409, 'No bot token', undefined, t.dashboard.noTokenToClear());
 }

 const stranded = await strandedDmTickets.call(this, settingsId);
 const card: ActionCard = {
  title: t.settings.clearTokenLabel(),
  rows: [
   { label: t.dashboard.system(), value: row.name || `#${row.id}` },
   { label: t.dashboard.openDmTickets(), value: String(stranded) },
  ],
  consequences: [
   t.dashboard.runsUnderDefault(),
   ...(stranded ? [t.dashboard.strandedTickets({ count: String(stranded) })] : []),
  ],
  channels: [],
 };

 return { t, stranded, card };
};

export const checkClearBotToken = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
): Promise<ActionCard> {
 return (await clearCard.call(this, guildId, userId, settingsId)).card;
};

export const runClearBotToken = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
): Promise<ActionResult> {
 const { t, stranded } = await clearCard.call(this, guildId, userId, settingsId);
 await clearSystemToken.call(this, guildId, settingsId);

 return { result: { cleared: true, stranded }, summary: t.settings.botTokenCleared() };
};

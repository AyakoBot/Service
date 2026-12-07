import type { TicketPanel as TicketPanelRow } from '@ayako/database';

import {
 assertDashboardAccess,
 resolveChannel,
 type ActionCard,
 type ActionResult,
} from '../../../Util/dashboardAccess.js';
import { BridgeError } from '../../settings/Util/bridgeGuard.js';
import type TicketPlugin from '../Plugin.js';
import type { TicketTranslator } from '../Plugin.js';

import { assertRowIds, isRowId } from './botIdentity.js';
import { activePanelKinds, forumChannelTypes, renderHubPanel } from './renderPanel.js';
import { kindOptionLabel } from './systemLabel.js';

export enum PanelRefusal {
 NotFound = 'notFound',
 NoChannel = 'noChannel',
 NoKinds = 'noKinds',
}

type PostablePanel = TicketPanelRow & { channel: string };

const panelRefusals: Record<PanelRefusal, (t: TicketTranslator) => BridgeError> = {
 [PanelRefusal.NotFound]: (t) =>
  new BridgeError(404, 'Unknown row', undefined, t.panel.errors.notFound()),
 [PanelRefusal.NoChannel]: (t) =>
  new BridgeError(409, 'No channel', undefined, t.panel.errors.channelRequired()),
 [PanelRefusal.NoKinds]: (t) =>
  new BridgeError(409, 'No active kinds', undefined, t.panel.errors.noActiveKinds()),
};

export const postablePanel = async function (
 this: TicketPlugin,
 guildId: string,
 panelId: string,
): Promise<PostablePanel | PanelRefusal> {
 if (!isRowId(panelId)) return PanelRefusal.NotFound;

 const panel = await this.client.db.client.ticketPanel.findFirst({
  where: { id: panelId, guild: guildId },
 });
 if (!panel) return PanelRefusal.NotFound;

 const { channel } = panel;
 if (!channel) return PanelRefusal.NoChannel;

 const kinds = await activePanelKinds.call(this, panel);
 return kinds.length ? { ...panel, channel } : PanelRefusal.NoKinds;
};

const preparePost = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 panelId: string,
) {
 assertRowIds(panelId);
 await assertDashboardAccess.call(this, guildId, userId);

 const t = await this.t(guildId);
 const panel = await postablePanel.call(this, guildId, panelId);
 if (typeof panel === 'string') throw panelRefusals[panel](t);

 const channel = await resolveChannel.call(this, guildId, panel.channel);
 const kinds = await activePanelKinds.call(this, panel);
 const card: ActionCard = {
  title: t.dashboard.postPanelTitle(),
  rows: [
   { label: t.base.t.Channel(), value: panel.channel },
   {
    label: t.panel.fields.kinds(),
    value: kinds.map((kind) => kindOptionLabel(t, kind)).join(', '),
   },
  ],
  consequences: [
   panel.message ? t.dashboard.panelUpdated() : t.dashboard.panelPosted(),
   ...(forumChannelTypes.includes(channel.type) ? [t.dashboard.panelForumPost()] : []),
  ],
  channels: [panel.channel],
 };

 return { t, panel, card };
};

export const checkPostTicketPanel = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 panelId: string,
): Promise<ActionCard> {
 return (await preparePost.call(this, guildId, userId, panelId)).card;
};

export const runPostTicketPanel = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 panelId: string,
): Promise<ActionResult> {
 const { t, panel } = await preparePost.call(this, guildId, userId, panelId);

 const messageId = await renderHubPanel.call(this, panel);
 if (!messageId) {
  throw new BridgeError(502, 'Could not post', undefined, t.panel.errors.postFailed());
 }

 return {
  result: { posted: true, updated: messageId === panel.message },
  summary: t.panel.posted(),
 };
};

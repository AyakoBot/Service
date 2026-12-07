import { TicketState, type TicketSetting, type TicketTier } from '@ayako/database';

import type { ActionCard } from '../../../Util/dashboardAccess.js';
import { formatDurationSeconds } from '../../../Util/durationSeconds.js';
import { BridgeError, isRecord } from '../../settings/Util/bridgeGuard.js';
import { MoveDirection, TierOp } from '../Classes/Enums.js';
import TicketTierEntry, { type TierInput } from '../Classes/TicketTierEntry.js';
import type TicketPlugin from '../Plugin.js';
import type { TicketTranslator } from '../Plugin.js';

import { dashboardSystem, isRowId } from './botIdentity.js';
import { checkTierInput, tierErrorText, usesThreads } from './tierInput.js';

type SaveChange = { op: TierOp.Save; tierId: string | null; input: TierInput };
type DeleteChange = { op: TierOp.Delete; tierId: string };
type MoveChange = { op: TierOp.Move; tierId: string; direction: MoveDirection };

export type TierChange = SaveChange | DeleteChange | MoveChange;

export type TierView = {
 id: string;
 name: string;
 rank: number;
 claimRoles: string[];
 category: string | null;
 channel: string | null;
 reminderSeconds: number;
};

type TierContext = {
 t: TicketTranslator;
 settings: TicketSetting;
 entry: TicketTierEntry;
 tiers: TicketTier[];
 tier: TicketTier | null;
};

type PreparedChange = { card: ActionCard; apply: () => Promise<unknown> };

const isOptionalText = (value: unknown) =>
 value === undefined || value === null || typeof value === 'string';

const isInput = (input: unknown) =>
 isRecord(input) &&
 typeof input.name === 'string' &&
 Array.isArray(input.claimRoles) &&
 input.claimRoles.every((id) => typeof id === 'string') &&
 isOptionalText(input.category) &&
 isOptionalText(input.channel) &&
 (input.reminderSeconds === undefined || typeof input.reminderSeconds === 'number');

const validChange: Record<TierOp, (change: Record<string, unknown>) => boolean> = {
 [TierOp.Save]: (change) =>
  (change.tierId === null || change.tierId === undefined || isRowId(change.tierId)) &&
  isInput(change.input),
 [TierOp.Delete]: (change) => isRowId(change.tierId),
 [TierOp.Move]: (change) =>
  isRowId(change.tierId) &&
  Object.values(MoveDirection).includes(change.direction as MoveDirection),
};

const assertChange = (change: unknown) => {
 const op = isRecord(change) ? Object.values(TierOp).find((known) => known === change.op) : null;
 if (!op || !validChange[op](change as Record<string, unknown>)) {
  throw new BridgeError(400, 'Invalid request');
 }
};

const toView = (tier: TicketTier): TierView => ({
 id: String(tier.id),
 name: tier.name,
 rank: tier.rank,
 claimRoles: tier.claimRoles,
 category: tier.category,
 channel: tier.channel,
 reminderSeconds: Number(tier.reminderSeconds),
});

const tierRefusal = function (this: TicketPlugin, t: TicketTranslator, error: Error): BridgeError {
 const say = tierErrorText(t, error.message);
 if (say !== null) return new BridgeError(422, 'Invalid tier', undefined, say);

 this.nonFatalError(error, 'tierChange');
 return new BridgeError(422, 'Try again', undefined, t.base.t.refusals.tryAgain());
};

const shown = (t: TicketTranslator, value: string | null | undefined) => value || t.base.t.None();

const changed = (from: string | null, to: string) =>
 (from === null || from === to ? to : `${from} → ${to}`);

const saveRows = (ctx: TierContext, input: TierInput) => {
 const { t, settings, tier } = ctx;
 const threads = usesThreads(settings);
 const placement = threads ? input.channel : input.category;
 const roles = (ids: string[]) => shown(t, ids.join(', '));
 const reminder = (seconds: number) => shown(t, formatDurationSeconds(seconds));

 return [
  { label: t.base.t.name(), value: changed(tier && tier.name, input.name) },
  {
   label: t.tierEditor.claimRoles(),
   value: changed(tier && roles(tier.claimRoles), roles(input.claimRoles)),
  },
  {
   label: threads ? t.settings.fields.channel() : t.settings.fields.category(),
   value: changed(
    tier && shown(t, threads ? tier.channel : tier.category),
    shown(t, placement),
   ),
  },
  {
   label: t.tierEditor.reminderSeconds(),
   value: changed(
    tier && reminder(Number(tier.reminderSeconds)),
    reminder(input.reminderSeconds ?? 0),
   ),
  },
 ];
};

const prepareSave = async function (
 this: TicketPlugin,
 guildId: string,
 ctx: TierContext,
 change: SaveChange,
): Promise<PreparedChange> {
 const { t, settings, entry, tiers, tier } = ctx;
 const input = await checkTierInput.call(this, guildId, settings, {
  name: change.input.name,
  claimRoles: change.input.claimRoles,
  category: change.input.category ?? null,
  channel: change.input.channel ?? null,
  reminderSeconds: change.input.reminderSeconds ?? 0,
 });
 if (typeof input === 'string') throw tierRefusal.call(this, t, new Error(input));

 const names = tier
  ? tiers.map((other) => (other === tier ? input.name : other.name))
  : [...tiers.map((other) => other.name), input.name];
 await entry.assertForumBudget(settings, names).catch((error: Error) => {
  throw tierRefusal.call(this, t, error);
 });

 const placement = input.channel ?? input.category;
 return {
  card: {
   title: tier ? t.tierEditor.editTitle() : t.tierEditor.addTitle(),
   rows: saveRows(ctx, input),
   consequences: [
    tier
     ? t.dashboard.tierUpdated()
     : t.dashboard.tierAdded({ position: String(tiers.length + 1) }),
   ],
   channels: placement ? [placement] : [],
  },
  apply: () =>
   tier ? entry.edit(settings, String(tier.id), input) : entry.create(settings, input),
 };
};

const prepareDelete = async function (
 this: TicketPlugin,
 ctx: TierContext & { tier: TicketTier },
): Promise<PreparedChange> {
 const { t, entry, tier } = ctx;
 const open = await this.client.db.client.ticket.count({
  where: { tierId: String(tier.id), state: { in: [TicketState.opened, TicketState.claimed] } },
 });

 return {
  card: {
   title: t.dashboard.deleteTierTitle(),
   rows: [
    { label: t.base.t.name(), value: tier.name },
    { label: t.dashboard.openTickets(), value: String(open) },
   ],
   consequences: [t.dashboard.tierDeleted()],
   channels: [],
  },
  apply: () => entry.remove(String(tier.id)),
 };
};

const prepareMove = (
 ctx: TierContext & { tier: TicketTier },
 change: MoveChange,
): PreparedChange => {
 const { t, entry, tiers, tier } = ctx;
 const index = tiers.indexOf(tier);
 const target = change.direction === MoveDirection.Up ? index - 1 : index + 1;
 const moves = target >= 0 && target < tiers.length;

 return {
  card: {
   title: t.dashboard.moveTierTitle(),
   rows: [
    { label: t.base.t.name(), value: tier.name },
    {
     label: t.dashboard.position(),
     value: moves ? `${index + 1} → ${target + 1}` : String(index + 1),
    },
   ],
   consequences: [
    moves ? t.dashboard.tierMoved({ position: String(target + 1) }) : t.dashboard.tierUnmoved(),
   ],
   channels: [],
  },
  apply: () => entry.move(String(tier.id), change.direction),
 };
};

const prepareChange = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
 change: TierChange,
): Promise<PreparedChange & { t: TicketTranslator; entry: TicketTierEntry }> {
 assertChange(change);
 const { t, row: settings } = await dashboardSystem.call(this, guildId, userId, settingsId);

 const entry = new TicketTierEntry(this.client, settingsId);
 const tiers = await entry.list();
 const tier = change.tierId
  ? (tiers.find((other) => String(other.id) === change.tierId) ?? null)
  : null;
 if (change.tierId && !tier) {
  throw new BridgeError(404, 'Unknown row', undefined, t.base.t.refusals.unknownRow());
 }

 const ctx = { t, settings, entry, tiers, tier };
 switch (change.op) {
  case TierOp.Save:
   return { t, entry, ...(await prepareSave.call(this, guildId, ctx, change)) };
  case TierOp.Delete:
   return { t, entry, ...(await prepareDelete.call(this, { ...ctx, tier: tier as TicketTier })) };
  case TierOp.Move:
   return { t, entry, ...prepareMove({ ...ctx, tier: tier as TicketTier }, change) };
 }
};

export const listTiers = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
): Promise<TierView[]> {
 await dashboardSystem.call(this, guildId, userId, settingsId);
 return (await new TicketTierEntry(this.client, settingsId).list()).map(toView);
};

export const checkTierChange = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
 change: TierChange,
): Promise<ActionCard> {
 return (await prepareChange.call(this, guildId, userId, settingsId, change)).card;
};

export const applyTierChange = async function (
 this: TicketPlugin,
 guildId: string,
 userId: string,
 settingsId: string,
 change: TierChange,
): Promise<{ tiers: TierView[] }> {
 const { t, entry, apply } = await prepareChange.call(this, guildId, userId, settingsId, change);
 await apply().catch((error: Error) => {
  throw tierRefusal.call(this, t, error);
 });

 return { tiers: (await entry.list()).map(toView) };
};


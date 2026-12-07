import { RequestHandlerError } from '@ayako/api';
import type { SettingsBridgeRequest } from '@ayako/utility';
import { ChannelType, PermissionFlagsBits } from '@discordjs/core';

import type Plugin from '../../../Classes/abstracts/Plugin.js';
import { highestPositionIn, roleIndexFrom } from '../../../Util/roleHierarchy.js';
import { noSavedDesign, savedDesignPickPattern } from '../../../Util/savedRef.js';
import type { Sentinel } from '../../../Util/sentinel.js';
import { EditorType } from '../EditorType.js';
import type SettingsPlugin from '../Plugin.js';
import { FieldArity, type ResolvedSchema, type SettingsField } from '../SettingsSchema.js';

import { resolveFieldOptions } from './resolveFieldOptions.js';

export class BridgeError extends Error {
 constructor(
  readonly status: number,
  message: string,
  readonly path?: string,
  readonly say?: string,
 ) {
  super(message);
 }
}

export const liveSchema = function (
 this: SettingsPlugin,
 guildId: string,
 setting: string,
): ResolvedSchema {
 const resolved = this.resolveSchema(setting);
 if (!resolved || !resolved.plugin.isLiveFor(guildId)) {
  throw new BridgeError(404, 'Unknown setting');
 }
 return resolved;
};

export enum BridgeOp {
 List = 'list',
 Describe = 'describe',
 Set = 'set',
 Check = 'check',
 Create = 'create',
 Delete = 'delete',
 DesignGet = 'design.get',
 DesignSet = 'design.set',
 DesignUsedBy = 'design.usedBy',
 DesignSend = 'design.send',
 Placeholders = 'placeholders',
 Bindings = 'bindings',
}

export enum BridgeSendKind {
 Channel = 'channel',
 Webhook = 'webhook',
 Edit = 'edit',
}

const MAX_ITEMS = 25;
const MAX_LENGTH = 4000;
export const ORIGIN = 'settings.bridge';

const SNOWFLAKE = /^\d{17,20}$/;
const ROLE_MANAGERS = PermissionFlagsBits.Administrator | PermissionFlagsBits.ManageRoles;

const CHANNEL_EDITORS = [
 EditorType.Channel,
 EditorType.Channels,
 EditorType.Category,
 EditorType.Voice,
];
const ROLE_EDITORS = [EditorType.Role, EditorType.Roles];
const UNSUPPORTED_EDITORS = [
 EditorType.Mention,
 EditorType.Mentions,
 EditorType.Id,
 EditorType.GuildId,
];

const REQUIRED_STRINGS: Record<BridgeOp, string[]> = {
 [BridgeOp.List]: [],
 [BridgeOp.Describe]: ['setting'],
 [BridgeOp.Set]: ['setting', 'rowId', 'column'],
 [BridgeOp.Check]: ['setting'],
 [BridgeOp.Create]: ['setting'],
 [BridgeOp.Delete]: ['setting', 'rowId'],
 [BridgeOp.DesignGet]: ['setting', 'rowId'],
 [BridgeOp.DesignSet]: ['setting', 'rowId'],
 [BridgeOp.DesignUsedBy]: ['setting', 'rowId'],
 [BridgeOp.DesignSend]: ['setting'],
 [BridgeOp.Placeholders]: [],
 [BridgeOp.Bindings]: [],
};

const TARGET_STRINGS: Record<BridgeSendKind, string[]> = {
 [BridgeSendKind.Channel]: ['channelId'],
 [BridgeSendKind.Webhook]: ['channelId'],
 [BridgeSendKind.Edit]: ['messageLink'],
};

export const isRecord = (value: unknown): value is Record<string, unknown> =>
 !!value && typeof value === 'object' && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

const isOptionalString = (value: unknown) => value === undefined || typeof value === 'string';

const isDesign = (value: unknown) => !!value && typeof value === 'object';

const invalidRequest = () => new BridgeError(400, 'Invalid request');

const unprocessable = (message: string) => new BridgeError(422, message);

const validChanges = (changes: unknown) =>
 Array.isArray(changes) &&
 changes.length <= MAX_ITEMS &&
 changes.every((change) => isRecord(change) && isText(change.column));

const validTarget = (target: unknown) => {
 if (!isRecord(target)) return false;
 const kind = Object.values(BridgeSendKind).find((known) => known === target.kind);
 return (
  !!kind &&
  TARGET_STRINGS[kind].every((key) => isText(target[key])) &&
  [target.username, target.avatarUrl].every(isOptionalString)
 );
};

const SHAPE_CHECKS: Partial<Record<BridgeOp, (raw: Record<string, unknown>) => boolean>> = {
 [BridgeOp.Check]: (raw) => (raw.rowId === null || isText(raw.rowId)) && validChanges(raw.changes),
 [BridgeOp.DesignSet]: (raw) => raw.json === null || isDesign(raw.json),
 [BridgeOp.DesignSend]: (raw) =>
  isDesign(raw.json) && isOptionalString(raw.content) && validTarget(raw.target),
};

export const parseRequest = (raw: unknown): SettingsBridgeRequest => {
 if (!isRecord(raw)) throw invalidRequest();

 const op = Object.values(BridgeOp).find((known) => known === raw.op);
 if (!op) throw invalidRequest();

 const strings = ['id', 'guildId', 'userId', ...REQUIRED_STRINGS[op]];
 if (!strings.every((key) => isText(raw[key]))) throw invalidRequest();

 if (!(SHAPE_CHECKS[op]?.(raw) ?? true)) throw invalidRequest();

 return raw as unknown as SettingsBridgeRequest;
};

export interface CheckValueArgs {
 field: SettingsField;
 value: unknown;
 guildId: string;
 userId: string;
 stored: Record<string, unknown>;
 plugin: Plugin;
}

const isPrimitive = (value: unknown) =>
 ['string', 'number', 'boolean', 'bigint'].includes(typeof value);

const isNumeric = (value: unknown) =>
 typeof value === 'bigint' || (typeof value === 'number' && Number.isFinite(value));

const isDuration = (value: unknown) =>
 (typeof value === 'number' && Number.isInteger(value) && value >= 0) ||
 (typeof value === 'bigint' && value >= 0n);

const PRIMITIVE_CHECKS: Partial<Record<EditorType, (value: unknown) => boolean>> = {
 [EditorType.Boolean]: (value) => typeof value === 'boolean',
 [EditorType.Number]: isNumeric,
 [EditorType.Duration]: isDuration,
 [EditorType.User]: (value) => typeof value === 'string' && SNOWFLAKE.test(value),
 [EditorType.Users]: (value) => typeof value === 'string' && SNOWFLAKE.test(value),
};

const isMulti = (field: SettingsField) =>
 field.arity === FieldArity.Multi || field.editor === EditorType.Strings;

const toBigInt = (value: string | number) => {
 try {
  return BigInt(value);
 } catch {
  throw unprocessable('Expected a whole number');
 }
};

const normalise = ({ field, value, stored }: CheckValueArgs) =>
 typeof stored[field.column] === 'bigint' &&
 (typeof value === 'string' || typeof value === 'number')
  ? toBigInt(value)
  : value;

const itemsOf = (field: SettingsField, value: unknown): unknown[] => {
 const multi = isMulti(field);
 if (Array.isArray(value) !== multi) {
  throw unprocessable(multi ? 'Expected a list' : 'Expected a single value');
 }

 const items = multi ? (value as unknown[]) : [value];
 if (items.length > MAX_ITEMS) throw unprocessable(`At most ${MAX_ITEMS} values`);
 if (!items.every(isPrimitive)) throw unprocessable('Invalid value');
 if (items.some((item) => typeof item === 'string' && item.length > MAX_LENGTH)) {
  throw unprocessable(`At most ${MAX_LENGTH} characters`);
 }

 const typed = PRIMITIVE_CHECKS[field.editor];
 if (typed && !items.every(typed)) throw unprocessable('Invalid value');

 return items;
};

const isSavedDesignPick = (item: unknown) =>
 item === noSavedDesign || (typeof item === 'string' && savedDesignPickPattern.test(item));

const optionValues = async function (
 this: SettingsPlugin,
 args: CheckValueArgs,
 items: unknown[],
): Promise<unknown[]> {
 if (args.field.savedDesign) {
  if (!items.every(isSavedDesignPick)) throw unprocessable('Not a saved design');
  return items;
 }

 const [resolved] = await resolveFieldOptions([args.field], {
  client: this.client,
  plugin: args.plugin,
  guildId: args.guildId,
 });
 const options = Array.isArray(resolved?.options) ? resolved.options : [];
 if (!options.length && typeof args.field.options === 'function') {
  throw unprocessable('No options are available for this right now');
 }
 if (!options.length) return items;

 return items.map((item) => {
  const option = options.find((o) => String(o.value) === String(item));
  if (!option) throw unprocessable('Not one of the options');
  return option.value;
 });
};

const channelTypesOf = (field: SettingsField): ChannelType[] =>
 field.editor === EditorType.Category ? [ChannelType.GuildCategory] : (field.channelTypes ?? []);

const checkChannels = async function (this: SettingsPlugin, args: CheckValueArgs, ids: unknown[]) {
 const types = channelTypesOf(args.field);

 await Promise.all(
  ids.map(async (id) => {
   const channel =
    (await this.client.cache.channels.get(String(id))) ??
    (await this.client.cache.threads.get(String(id)));
   if (!channel || channel.guild_id !== args.guildId) throw unprocessable('Unknown channel');
   if (types.length && !types.includes(channel.type)) {
    throw unprocessable('This channel type is not allowed here');
   }
  }),
 );
};

const fetched = <T>(result: T | Sentinel): T | null =>
 result instanceof RequestHandlerError ? null : result;

const ownerOf = async function (this: SettingsPlugin, guildId: string) {
 const cached = await this.client.cache.guilds.get(guildId);
 if (cached) return cached.owner_id;

 const api = await this.getAPI(guildId);
 const guild = fetched(
  await api.guilds.get(guildId, {}, { origin: ORIGIN, reason: 'Checking the server owner' }),
 );
 return guild?.owner_id ?? null;
};

const memberRolesOf = async function (this: SettingsPlugin, guildId: string, userId: string) {
 const cached = await this.client.cache.members.get(guildId, userId);
 if (cached) return cached.roles;

 const api = await this.getAPI(guildId);
 const member = fetched(
  await api.guilds.getMember(guildId, userId, {
   origin: ORIGIN,
   reason: 'Checking the role hierarchy',
  }),
 );
 return member?.roles ?? null;
};

const storedIds = ({ stored, field }: CheckValueArgs) => {
 const value = stored[field.column];
 return new Set((Array.isArray(value) ? value : [value]).filter(Boolean).map(String));
};

const permissionsOf = (roles: { id: string; permissions: string }[], ids: string[]) =>
 roles
  .filter((role) => ids.includes(role.id))
  .reduce((bits, role) => bits | BigInt(role.permissions), 0n);

const checkRoles = async function (this: SettingsPlugin, args: CheckValueArgs, ids: unknown[]) {
 const roles = await this.client.cache.roles.getAll(args.guildId);
 const index = roleIndexFrom(roles);
 if (ids.some((id) => !index.has(String(id)))) throw unprocessable('Unknown role');

 const kept = storedIds(args);
 const added = ids.map(String).filter((id) => !kept.has(id));
 if (!added.length) return;
 if (added.some((id) => id === args.guildId || index.get(id)?.managed)) {
  throw unprocessable('@everyone and bot or integration roles cannot be picked here');
 }

 if ((await ownerOf.call(this, args.guildId)) === args.userId) return;

 const own = await memberRolesOf.call(this, args.guildId, args.userId);
 if (!own) throw unprocessable('Could not resolve your server membership, try again');

 if (!(permissionsOf(roles, [args.guildId, ...own]) & ROLE_MANAGERS)) {
  throw new BridgeError(403, 'You need Manage Roles to add roles here');
 }

 const highest = highestPositionIn(index, own);
 if (added.some((id) => (index.get(id)?.position ?? 0) >= highest)) {
  throw new BridgeError(403, 'You can only pick roles below your highest role');
 }
};

export const checkValue = async function (
 this: SettingsPlugin,
 args: CheckValueArgs,
): Promise<unknown> {
 if (args.value === null || args.value === '') return null;
 if (UNSUPPORTED_EDITORS.includes(args.field.editor)) {
  throw unprocessable('This field cannot be set from the dashboard');
 }

 const items = await optionValues.call(this, args, itemsOf(args.field, normalise(args)));
 if (CHANNEL_EDITORS.includes(args.field.editor)) await checkChannels.call(this, args, items);
 if (ROLE_EDITORS.includes(args.field.editor)) await checkRoles.call(this, args, items);

 return isMulti(args.field) ? items : items[0];
};

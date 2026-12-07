import { Prisma } from '@ayako/database';
import {
 createRedisWrapper,
 settingsBridgeChannel,
 settingsBridgeReplyChannel,
 type BridgeCheck,
 type BridgeField,
 type BridgePluginSummary,
 type BridgeRow,
 type BridgeSchema,
 type SettingsBridgeReply,
 type SettingsBridgeRequest,
} from '@ayako/utility';

import type Plugin from '../../../Classes/abstracts/Plugin.js';
import { isBotPresent } from '../../../Util/botPresence.js';
import { savedDesignName } from '../../../Util/savedRef.js';
import { notifyRowChange } from '../Events/InteractionCreate/navigator.js';
import type SettingsPlugin from '../Plugin.js';
import type {
 ResolvedSchema,
 RowGuardContext,
 SettingsField,
 SettingsSchemaDef,
} from '../SettingsSchema.js';

import { activateBlockers } from './activateBlockers.js';
import { applyFieldTransform } from './applyFieldTransform.js';
import { bindings, placeholders } from './bridgeCatalog.js';
import { getDesign, setDesign, usedBy } from './bridgeDesigns.js';
import {
 BridgeError,
 BridgeOp,
 checkValue,
 liveSchema,
 ORIGIN,
 parseRequest,
} from './bridgeGuard.js';
import { sendDesign } from './bridgeSend.js';
import { dbErrorText } from './dbErrorText.js';
import { globalSchemaTranslator } from './globalSchemaTranslator.js';
import persistFieldValue from './persistFieldValue.js';
import { resolveFieldOptions } from './resolveFieldOptions.js';
import { resolveVirtualFields } from './resolveVirtualFields.js';

enum BridgeEnv {
 Prod = 'prod',
 Dev = 'dev',
}

export const toJSONSafe = (value: unknown): unknown => {
 if (typeof value === 'bigint') return value.toString();
 if (value instanceof Date) return value.toISOString();
 if (Prisma.Decimal.isDecimal(value)) return Number(value.toString());
 if (Array.isArray(value)) return value.map(toJSONSafe);
 if (value && typeof value === 'object') {
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJSONSafe(v)]));
 }
 return value;
};

const safely = <T>(fn: () => T, fallback: T): T => {
 try {
  return fn();
 } catch {
  return fallback;
 }
};

export const toBridgeField = (field: SettingsField): BridgeField => ({
 column: field.column,
 editor: field.editor,
 label: field.label,
 description: field.description,
 arity: field.arity,
 options: Array.isArray(field.options) ? field.options : undefined,
 channelTypes: field.channelTypes as number[] | undefined,
 required: field.required,
 secret: field.secret,
 multiline: field.multiline,
 ms: field.ms,
 headerToggle: field.headerToggle,
 virtual: field.virtual ? true : undefined,
 help: field.help,
});

const categoryOf = (plugin: Plugin): string | null =>
 safely(() => plugin.getCommands().settings.find((s) => s.category)?.category ?? null, null);

const enabledOf = (def: SettingsSchemaDef, rows: Record<string, unknown>[]): boolean => {
 const toggle = def.groups.flatMap((g) => g.fields).find((f) => f.headerToggle)?.column;
 return !toggle || rows.some((row) => row[toggle] === true);
};

const rowsOf = function (
 this: SettingsPlugin,
 def: SettingsSchemaDef,
 guildId: string,
): Promise<Record<string, unknown>[]> {
 return this.tableClient(def.table)
  .findMany({ where: { guild: guildId } })
  .catch((error: Error) => {
   this.nonFatalError(error, ORIGIN);
   return [];
  });
};

export async function list(this: SettingsPlugin, guildId: string): Promise<BridgePluginSummary[]> {
 const live = this.client.plugins.filter((p) => p.settingsSchema && p.isLiveFor(guildId));

 return Promise.all(
  live.map(async (plugin): Promise<BridgePluginSummary> => {
   const def = plugin.settingsSchema as SettingsSchemaDef;
   const t = await plugin.t(guildId);
   const schema = globalSchemaTranslator(t, def);
   const rows = await rowsOf.call(this, def, guildId);
   const key = plugin.botKey;

   return {
    setting: plugin.settingName,
    name: plugin.name,
    title: schema.title ?? plugin.name,
    description: schema.overviewDescription,
    category: categoryOf(plugin),
    multiRow: def.multiRow,
    enabled: enabledOf(def, rows),
    rows: rows.length,
    bot: key ? { key, present: await isBotPresent(this.client.cache, guildId, key) } : null,
    dependencies: plugin.dependencies.map(String),
    extras: await Promise.all(
     Object.entries(plugin.extraSchemas ?? {})
      .filter(([, extra]) => extra !== def)
      .map(async ([setting, extra]) => ({
       setting,
       title: globalSchemaTranslator(t, extra).title ?? setting,
       enabled: enabledOf(extra, await rowsOf.call(this, extra, guildId)),
      })),
    ),
   };
  }),
 );
}

const isProseOnly = (field: SettingsField, value: unknown) =>
 !!field.virtual?.prose &&
 typeof value === 'string' &&
 !(Array.isArray(field.options) ? field.options : []).some((o) => String(o.value) === value);

const designNamer = (fields: SettingsField[], ctx: RowGuardContext) => {
 const lookups = new Map<string, Promise<string | null>>();
 const nameOf = (value: unknown): Promise<string | null> => {
  const key = String(value ?? '');
  const known = lookups.get(key);
  if (known) return known;

  const lookup = savedDesignName(ctx, value);
  lookups.set(key, lookup);
  return lookup;
 };

 return async (values: Record<string, unknown>): Promise<Record<string, string>> => {
  const names = await Promise.all(
   fields
    .filter((field) => field.savedDesign)
    .map(async (field) => [field.column, await nameOf(values[field.column])] as const),
  );

  return Object.fromEntries(
   names.filter((entry): entry is readonly [string, string] => !!entry[1]),
  );
 };
};

export async function describe(
 this: SettingsPlugin,
 guildId: string,
 setting: string,
): Promise<BridgeSchema> {
 const resolved = liveSchema.call(this, guildId, setting);
 const schema = globalSchemaTranslator(await resolved.plugin.t(guildId), resolved.schema);
 const ctx = { client: this.client, plugin: resolved.plugin, guildId };

 const fields = await resolveFieldOptions(
  schema.groups.flatMap((g) => g.fields),
  ctx,
 );
 const byColumn = new Map(fields.map((f) => [f.column, f]));

 const delegate = this.tableClient(resolved.schema.table);
 const stored = schema.multiRow
  ? (await delegate.findMany({ where: { guild: guildId } })).sort((a, b) =>
     String(a.id).localeCompare(String(b.id)),
    )
  : [await delegate.findFirst({ where: { guild: guildId } })].filter(
     (row): row is Record<string, unknown> => !!row,
    );

 const designNamesOf = designNamer(fields, ctx);
 const rows = await Promise.all(
  stored.map(async (stored): Promise<BridgeRow> => {
   const row = { ...stored, ...(await resolveVirtualFields(fields, stored, ctx)) };
   const values: Record<string, unknown> = {};
   const hidden: Record<string, string> = {};
   const hiddenGroups: Record<string, string> = {};
   const footers: Record<string, string> = {};

   for (const field of fields) {
    values[field.column] = field.secret
     ? row[field.column]
       ? true
       : null
     : toJSONSafe(row[field.column]);
    if (isProseOnly(field, values[field.column])) values[field.column] = null;
    const shown = field.showIf ? safely(() => field.showIf!(row), { ok: true }) : { ok: true };
    if (!shown.ok) hidden[field.column] = shown.reason ?? '';
   }

   await Promise.all(
    schema.groups.map(async (group) => {
     const shown = group.showIf ? safely(() => group.showIf!(row), { ok: true }) : { ok: true };
     const available = group.availableIf
      ? await group.availableIf(row, ctx).catch(() => ({ ok: true }) as const)
      : { ok: true };
     if (!shown.ok) hiddenGroups[group.id] = shown.reason ?? '';
     else if (!available.ok) hiddenGroups[group.id] = available.reason ?? '';
     const footer = group.footer ? safely(() => group.footer!(row), '') : '';
     if (footer) footers[group.id] = footer;
    }),
   );

   return {
    id: String(row.id),
    label: safely(() => schema.rowLabel(row), String(row.id)),
    summary: schema.rowSummary ? safely(() => schema.rowSummary!(row), undefined) : undefined,
    subtitle: schema.rowSubtitle ? safely(() => schema.rowSubtitle!(row), undefined) : undefined,
    values,
    hidden,
    hiddenGroups,
    footers,
    designNames: await designNamesOf(values),
   };
  }),
 );

 return {
  setting,
  title: schema.title ?? resolved.plugin.name,
  description: schema.overviewDescription,
  multiRow: schema.multiRow,
  groups: schema.groups.map((group) => ({
   id: group.id,
   label: group.label,
   description: group.description,
   fields: group.fields.map((f) => toBridgeField(byColumn.get(f.column) ?? f)),
   actions: (group.actions ?? []).map((a) => ({ label: a.label, description: a.description })),
  })),
  rows,
 };
}

type PrepareArgs = {
 guildId: string;
 userId: string;
 setting: string;
 rowId: string;
 column: string;
 value: unknown;
 stored?: Record<string, unknown>;
 overlay?: Record<string, unknown>;
 dryRun?: boolean;
};

const unavailable = (reason?: string) =>
 new BridgeError(409, reason || 'Not available with the current settings');

const storedRow = async function (
 this: SettingsPlugin,
 args: PrepareArgs,
 resolved: ResolvedSchema,
): Promise<Record<string, unknown>> {
 if (args.stored) return args.stored;

 const delegate = this.tableClient(resolved.schema.table);
 const found = await delegate.findFirst({ where: { id: args.rowId, guild: args.guildId } });
 if (found) return found;
 if (!resolved.schema.multiRow && args.rowId === args.guildId) {
  return delegate.create({ data: { id: args.guildId, guild: args.guildId } });
 }
 throw new BridgeError(404, 'Unknown row');
};

const prepare = async function (this: SettingsPlugin, args: PrepareArgs) {
 const { guildId, column } = args;
 const resolved = liveSchema.call(this, guildId, args.setting);
 const schema = globalSchemaTranslator(await resolved.plugin.t(guildId), resolved.schema);
 const group = schema.groups.find((g) => g.fields.some((f) => f.column === column));
 const field = group?.fields.find((f) => f.column === column);
 if (!group || !field) throw new BridgeError(404, 'Unknown field');
 if (field.secret) throw new BridgeError(403, 'Set this in Discord with /settings');

 const stored = await storedRow.call(this, args, resolved);
 const ctx = { client: this.client, plugin: resolved.plugin, guildId };
 const row = {
  ...stored,
  ...(await resolveVirtualFields(
   schema.groups.flatMap((g) => g.fields),
   stored,
   ctx,
  )),
  ...args.overlay,
 };
 for (const check of [group.showIf?.(row), field.showIf?.(row)]) {
  if (check && !check.ok) throw unavailable(check.reason);
 }
 const available = group.availableIf ? await group.availableIf(row, ctx) : { ok: true };
 if (!available.ok) throw unavailable(available.reason);

 const value = await checkValue.call(this, {
  field,
  value: args.value,
  guildId,
  userId: args.userId,
  stored,
  plugin: resolved.plugin,
 });

 if (field.headerToggle && value === true) {
  const missing = activateBlockers(schema, row, column);
  if (missing.length) {
   throw new BridgeError(409, `Fill these in first: ${missing.map((f) => f.label).join(', ')}`);
  }
 }

 const validation = field.validate?.(value, args.dryRun ? row : stored);
 if (validation && !validation.ok) throw new BridgeError(422, validation.reason ?? 'Invalid value');

 const transformed = await applyFieldTransform(field, value, {
  client: this.client,
  plugin: resolved.plugin,
  guildId,
  rowId: args.rowId,
  dryRun: args.dryRun,
 });
 if ('error' in transformed) throw new BridgeError(422, transformed.error);

 return { resolved, schema, field, stored, row, value: transformed.value };
};

const isDbRejection = (error: unknown): error is Error =>
 error instanceof Prisma.PrismaClientValidationError ||
 error instanceof Prisma.PrismaClientKnownRequestError;

export async function set(
 this: SettingsPlugin,
 args: {
  guildId: string;
  userId: string;
  setting: string;
  rowId: string;
  column: string;
  value: unknown;
 },
): Promise<BridgeSchema> {
 const { guildId, setting, rowId } = args;
 const { resolved, field, stored, value } = await prepare.call(this, {
  guildId,
  userId: args.userId,
  setting,
  rowId,
  column: args.column,
  value: args.value,
 });

 const written = await persistFieldValue
  .call(this, {
   field,
   value,
   row: stored,
   table: resolved.schema.table,
   rowId,
   guildId,
   owner: resolved.plugin,
  })
  .catch((error: unknown) => {
   if (isDbRejection(error)) throw new BridgeError(422, dbErrorText(error) ?? 'Invalid value');
   throw error;
  });
 if (!written.ok) throw new BridgeError(422, written.reason ?? 'Could not save');

 await notifyRowChange.call(this, resolved, guildId, rowId);
 return describe.call(this, guildId, setting);
}

export async function check(
 this: SettingsPlugin,
 args: {
  guildId: string;
  userId: string;
  setting: string;
  rowId: string | null;
  changes: { column: string; value: unknown }[];
 },
): Promise<BridgeCheck> {
 const { guildId, setting } = args;
 const resolved = liveSchema.call(this, guildId, setting);
 const schema = globalSchemaTranslator(await resolved.plugin.t(guildId), resolved.schema);

 let stored: Record<string, unknown>;
 if (args.rowId === null) {
  if (!schema.multiRow) throw new BridgeError(400, 'Only multi-row settings have new entries');
  stored = { id: 'new', guild: guildId };
 } else {
  const found = await this.tableClient(resolved.schema.table).findFirst({
   where: { id: args.rowId, guild: guildId },
  });
  if (found) stored = found;
  else if (!schema.multiRow && args.rowId === guildId) stored = { id: guildId, guild: guildId };
  else throw new BridgeError(404, 'Unknown row');
 }

 const rowId = String(stored.id);
 const overlay: Record<string, unknown> = {};
 const changes: BridgeCheck['changes'] = [];
 for (const change of args.changes) {
  const prepared = await prepare.call(this, {
   guildId,
   userId: args.userId,
   setting,
   rowId,
   column: change.column,
   value: change.value,
   stored,
   overlay,
   dryRun: true,
  });
  overlay[change.column] = prepared.value;
  changes.push({
   column: change.column,
   label: prepared.field.label,
   editor: prepared.field.editor,
   from: toJSONSafe(prepared.row[change.column]),
   to: toJSONSafe(prepared.value),
  });
 }

 return {
  title: schema.title ?? resolved.plugin.name,
  rowLabel: args.rowId === null ? null : safely(() => schema.rowLabel(stored), rowId),
  changes,
 };
}

export async function create(
 this: SettingsPlugin,
 guildId: string,
 setting: string,
): Promise<{ rowId: string }> {
 const resolved = liveSchema.call(this, guildId, setting);
 if (!resolved.schema.multiRow) throw new BridgeError(400, 'Only multi-row settings have entries');

 const created = await this.tableClient(resolved.schema.table).create({
  data: { id: String(Date.now()), guild: guildId },
 });
 return { rowId: String(created.id) };
}

export async function remove(
 this: SettingsPlugin,
 args: { guildId: string; setting: string; rowId: string },
): Promise<BridgeSchema> {
 const { guildId, setting, rowId } = args;
 const resolved = liveSchema.call(this, guildId, setting);
 if (!resolved.schema.multiRow) throw new BridgeError(400, 'Only multi-row settings have entries');

 const delegate = this.tableClient(resolved.schema.table);
 const row = await delegate.findFirst({ where: { id: rowId, guild: guildId } });
 if (!row) throw new BridgeError(404, 'Unknown row');

 const guard = await resolved.schema.canDelete?.(row, {
  client: this.client,
  plugin: resolved.plugin,
  guildId,
 });
 if (guard && !guard.ok) {
  throw new BridgeError(409, guard.reason ?? (await this.t(guildId)).base.errors.unknownError());
 }

 const deleted = await delegate
  .deleteMany({ where: { id: rowId, guild: guildId } })
  .catch((error: Error) => error);
 if (deleted instanceof Error) {
  this.nonFatalError(deleted, 'settingsDelete');
  throw new BridgeError(500, dbErrorText(deleted) ?? 'Could not delete');
 }

 await notifyRowChange.call(this, resolved, guildId, rowId);
 return describe.call(this, guildId, setting);
}

type BridgeHandler = (this: SettingsPlugin, request: SettingsBridgeRequest) => Promise<unknown>;

const dispatch: Record<BridgeOp, BridgeHandler> = {
 [BridgeOp.List](request) {
  return list.call(this, request.guildId);
 },
 [BridgeOp.Describe](request) {
  return describe.call(this, request.guildId, (request as { setting: string }).setting);
 },
 [BridgeOp.Set](request) {
  return set.call(this, request as Parameters<typeof set>[0]);
 },
 [BridgeOp.Check](request) {
  return check.call(this, request as Parameters<typeof check>[0]);
 },
 [BridgeOp.Create](request) {
  return create.call(this, request.guildId, (request as { setting: string }).setting);
 },
 [BridgeOp.Delete](request) {
  return remove.call(this, request as Parameters<typeof remove>[0]);
 },
 [BridgeOp.DesignGet](request) {
  return getDesign.call(this, request as Parameters<typeof getDesign>[0]);
 },
 [BridgeOp.DesignSet](request) {
  return setDesign.call(this, request as Parameters<typeof setDesign>[0]);
 },
 [BridgeOp.DesignUsedBy](request) {
  return usedBy.call(this, request as Parameters<typeof usedBy>[0]);
 },
 [BridgeOp.DesignSend](request) {
  return sendDesign.call(this, request as Parameters<typeof sendDesign>[0]);
 },
 [BridgeOp.Placeholders](request) {
  return placeholders.call(this, request.guildId);
 },
 [BridgeOp.Bindings](request) {
  return bindings.call(this, request.guildId);
 },
};

const requestOf = (message: string): { raw: unknown; id: string } | null => {
 try {
  const raw: unknown = JSON.parse(message);
  const id = (raw as { id?: unknown } | null)?.id;
  return typeof id === 'string' && id ? { raw, id } : null;
 } catch {
  return null;
 }
};

export const replyTo = async function (
 this: SettingsPlugin,
 raw: unknown,
 id: string,
): Promise<SettingsBridgeReply> {
 try {
  const request = parseRequest(raw);
  return { id, ok: true, data: await dispatch[request.op as BridgeOp].call(this, request) };
 } catch (error) {
  if (error instanceof BridgeError) {
   const { status, message, path } = error;
   return { id, ok: false, status, error: message, ...(path === undefined ? {} : { path }) };
  }
  this.nonFatalError(error as Error, ORIGIN);
  return { id, ok: false, status: 500, error: 'Internal error' };
 }
};

const bridgeEnv = () =>
 Object.values(BridgeEnv).find((env) => env === process.env.SETTINGS_BRIDGE_ENV);

export async function startSettingsBridge(this: SettingsPlugin): Promise<boolean> {
 const env = bridgeEnv();
 if (!env) {
  this.logger.log('[Settings] Bridge off: SETTINGS_BRIDGE_ENV is not prod or dev');
  return false;
 }

 const requests = settingsBridgeChannel(env === BridgeEnv.Dev);
 const replies = settingsBridgeReplyChannel(env === BridgeEnv.Dev);
 const sub = createRedisWrapper({ db: 0 });
 const pub = createRedisWrapper({ db: 0 });

 const answer = async (message: string) => {
  const request = requestOf(message);
  if (!request) return;

  const claimed = await pub.set(`settings-bridge:claim:${request.id}`, '1', 'EX', 30, 'NX');
  if (claimed !== 'OK') return;

  await pub.publish(replies, JSON.stringify(await replyTo.call(this, request.raw, request.id)));
 };

 await sub.subscribe(requests);
 sub.on('message', (...args: unknown[]) => {
  const [channel, message] = args as [string, string];
  if (channel !== requests) return;
  answer(message).catch((error: Error) => this.nonFatalError(error, ORIGIN));
 });

 return true;
}

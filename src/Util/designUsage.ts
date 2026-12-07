import { Prisma } from '@ayako/database';
import type { BridgeDesignUse } from '@ayako/utility';

import type Client from '../Classes/Client.js';
import type Plugin from '../Classes/abstracts/Plugin.js';
import type {
 RowGuardContext,
 SettingsDelegate,
 SettingsSchemaDef,
 ShowIfResult,
} from '../Plugins/settings/SettingsSchema.js';

import { idColumn, SavedDesignKind, type SavedDesignRef } from './savedRef.js';

type Design = { id: unknown; name: string };

const foreignKeyViolation = 'P2003';

interface DesignField {
 plugin: string;
 setting: string;
 column: string;
 ref: SavedDesignRef;
}

interface DesignUser {
 plugin: string;
 use: BridgeDesignUse;
}

const designFields = function (this: Client): DesignField[] {
 const seen = new Set<SavedDesignRef>();

 return this.plugins.flatMap((plugin) =>
  [
   ...(plugin.settingsSchema
    ? [[plugin.settingName, plugin.settingsSchema] as [string, SettingsSchemaDef]]
    : []),
   ...Object.entries(plugin.extraSchemas ?? {}),
  ].flatMap(([setting, def]) =>
   def.groups
    .flatMap((group) => group.fields)
    .flatMap((field) => {
     if (!field.savedDesign || seen.has(field.savedDesign)) return [];
     seen.add(field.savedDesign);
     return [{ plugin: plugin.name, setting, column: field.column, ref: field.savedDesign }];
    }),
  ),
 );
};

const usersOf = async function (
 this: Client,
 guildId: string,
 kind: SavedDesignKind,
 design: Design,
): Promise<DesignUser[]> {
 const id = String(design.id);
 const tables = this.db.client as unknown as Record<string, SettingsDelegate>;

 const found = await Promise.all(
  designFields.call(this).map(async (field) => {
   const column = kind === SavedDesignKind.Embed ? field.ref.embed : field.ref.components;
   const where = {
    guild: guildId,
    OR: [
     { [idColumn(column)]: id },
     ...(design.name ? [{ [idColumn(column)]: null, [column]: design.name }] : []),
    ],
   };
   const rows = (await tables[field.ref.table]?.findMany({ where })) ?? [];

   return rows.map((row) => ({
    plugin: field.plugin,
    use: { setting: field.setting, rowId: String(row.id), field: field.column },
   }));
  }),
 );

 return found.flat();
};

export const designUsers = async function (
 this: Client,
 guildId: string,
 kind: SavedDesignKind,
 design: Design,
): Promise<BridgeDesignUse[]> {
 return (await usersOf.call(this, guildId, kind, design)).map((user) => user.use);
};

export const designDeleteGuard =
 (kind: SavedDesignKind) =>
 async (row: Design, ctx: RowGuardContext): Promise<ShowIfResult> => {
  const users = await usersOf.call(ctx.client, ctx.guildId, kind, row);
  if (!users.length) return { ok: true };

  const { base } = await ctx.plugin.t(ctx.guildId);
  const list = [...new Set(users.map((user) => user.plugin))].join(', ');
  return { ok: false, reason: base.savedDesigns.inUse({ list }) };
 };

const refusalOf = async function (
 this: Plugin,
 guildId: string,
 row: Design,
): Promise<string | null> {
 const guard = await this.settingsSchema?.canDelete?.(row, {
  client: this.client,
  plugin: this,
  guildId,
 });
 if (!guard || guard.ok) return null;
 return guard.reason ?? (await this.t(guildId)).base.errors.unknownError();
};

export const deleteSavedDesign = async function (
 this: Plugin,
 guildId: string,
 row: Design,
 remove: () => Promise<unknown>,
): Promise<string | null> {
 try {
  const refusal = await refusalOf.call(this, guildId, row);
  if (refusal) return refusal;

  await remove();
  return null;
 } catch (error) {
  this.nonFatalError(error as Error, 'deleteSaved');
  if (
   !(error instanceof Prisma.PrismaClientKnownRequestError) ||
   error.code !== foreignKeyViolation
  ) {
   return (error as Error).message;
  }

  return (
   (await refusalOf.call(this, guildId, row)) ?? (await this.t(guildId)).base.errors.unknownError()
  );
 }
};

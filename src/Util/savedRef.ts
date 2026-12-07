import type { APIEmbed, APIMessageTopLevelComponent } from 'discord-api-types/v10';

import type Client from '../Classes/Client.js';
import type {
 OptionsResolver,
 RowGuardContext,
 SettingsDelegate,
 SettingsFieldVirtual,
 ShowIfResult,
} from '../Plugins/settings/SettingsSchema.js';
import type { TableName } from '../Types/prisma.js';

import {
 countComponents,
 messageComponentLimit,
 type CountableComponent,
} from './componentBudget.js';

export enum SavedDesignKind {
 Embed = 'e',
 Components = 'c',
}

export const noSavedDesign = 'none';

export const designIdPattern = /^\d{1,20}$/;

export const savedDesignPickPattern = new RegExp(
 `^(${Object.values(SavedDesignKind).join('|')}):\\d+$`,
);

const optionLimit = 25;

export interface SavedDesignColumns {
 embed: string;
 components: string;
}

export interface SavedDesignRef extends SavedDesignColumns {
 table: TableName;
}

export interface SavedDesignRefs {
 embed: string | null;
 components: string | null;
 embedId: string | null;
 componentsId: string | null;
}

export interface SavedContent {
 embed?: APIEmbed;
 components?: APIMessageTopLevelComponent[];
}

interface SavedDesign {
 kind: SavedDesignKind;
 id: string;
 name: string;
 size: number;
}

export const idColumn = (column: string): string => `${column}Id`;

const refOf = (value: unknown): string | null =>
 value === null || value === undefined ? null : String(value);

export const designRefs = (row: object, columns: SavedDesignColumns): SavedDesignRefs => {
 const values = row as Record<string, unknown>;

 return {
  embed: refOf(values[columns.embed]),
  components: refOf(values[columns.components]),
  embedId: refOf(values[idColumn(columns.embed)]),
  componentsId: refOf(values[idColumn(columns.components)]),
 };
};

const designValue = (kind: SavedDesignKind, id: unknown): string => `${kind}:${String(id)}`;

const newestFirst = (a: SavedDesign, b: SavedDesign): number =>
 b.id.length - a.id.length || b.id.localeCompare(a.id);

const select = { id: true, name: true } as const;
const designSelect = { ...select, components: true } as const;

const sizeOf = (components: unknown): number =>
 Array.isArray(components) ? countComponents(components as CountableComponent[]) : 0;

const byName = (ctx: RowGuardContext, kind: SavedDesignKind, name: string) =>
 kind === SavedDesignKind.Embed
  ? ctx.client.db.client.customEmbed.findFirst({ where: { guild: ctx.guildId, name }, select })
  : ctx.client.db.client.customComponents.findFirst({
     where: { guild: ctx.guildId, name },
     select,
    });

const byId = async (
 ctx: RowGuardContext,
 kind: SavedDesignKind,
 id: string,
 componentsSelect: typeof select | typeof designSelect = designSelect,
) => {
 if (!designIdPattern.test(id)) return null;

 return kind === SavedDesignKind.Embed
  ? ctx.client.db.client.customEmbed.findFirst({ where: { guild: ctx.guildId, id }, select })
  : ctx.client.db.client.customComponents.findFirst({
     where: { guild: ctx.guildId, id },
     select: componentsSelect,
    });
};

const savedDesigns = async (ctx: RowGuardContext): Promise<SavedDesign[]> => {
 const where = { guild: ctx.guildId };
 const [embeds, components] = await Promise.all([
  ctx.client.db.client.customEmbed.findMany({ where, select }),
  ctx.client.db.client.customComponents.findMany({ where, select: designSelect }),
 ]);

 return [
  ...embeds.map((row) => ({
   kind: SavedDesignKind.Embed,
   id: String(row.id),
   name: row.name,
   size: 0,
  })),
  ...components.map((row) => ({
   kind: SavedDesignKind.Components,
   id: String(row.id),
   name: row.name,
   size: sizeOf(row.components),
  })),
 ].sort(newestFirst);
};

const designOptions = (limit: number): OptionsResolver => async (ctx) => {
 const { base } = await ctx.plugin.t(ctx.guildId);
 const designs = await savedDesigns(ctx);
 const shown = designs.slice(0, optionLimit - 1);
 const note =
  shown.length < designs.length
   ? {
      description: base.savedDesigns.truncated({
       shown: String(shown.length),
       total: String(designs.length),
      }),
     }
   : {};

 return [
  { label: base.t.None(), value: noSavedDesign, ...note },
  ...shown.map((design) => ({
   label: (design.name || design.id).slice(0, 100),
   value: designValue(design.kind, design.id),
   description:
    design.kind === SavedDesignKind.Embed
     ? base.savedDesigns.embed()
     : design.size > limit
       ? `${base.savedDesigns.components()} · ${base.savedDesigns.tooLarge({
          count: String(design.size),
          limit: String(limit),
         })}`
       : base.savedDesigns.components(),
  })),
 ];
};

const storedPick = async (
 ctx: RowGuardContext,
 kind: SavedDesignKind,
 id: string | null,
 name: string | null,
): Promise<string | null> => {
 if (id) return designValue(kind, id);
 if (!name) return null;

 const saved = await byName(ctx, kind, name);
 return saved ? designValue(kind, saved.id) : '';
};

const parsePick = (value: unknown): { kind: SavedDesignKind; id: string } | null => {
 const [kind, id] = String(value ?? '').split(':');
 if (!id) return null;
 if (kind === SavedDesignKind.Embed) return { kind: SavedDesignKind.Embed, id };
 if (kind === SavedDesignKind.Components) return { kind: SavedDesignKind.Components, id };
 return null;
};

export const savedDesignName = async (
 ctx: RowGuardContext,
 value: unknown,
): Promise<string | null> => {
 const pick = parsePick(value);
 return pick ? ((await byId(ctx, pick.kind, pick.id, select))?.name ?? null) : null;
};

export const savedDesignField = (
 table: TableName,
 columns: SavedDesignColumns,
 reserve = 0,
): { options: OptionsResolver; virtual: SettingsFieldVirtual; savedDesign: SavedDesignRef } => ({
 options: designOptions(messageComponentLimit - reserve),
 savedDesign: { table, ...columns },
 virtual: {
  read: async (row, ctx) => {
   const refs = designRefs(row, columns);

   return (
    (await storedPick(ctx, SavedDesignKind.Components, refs.componentsId, refs.components)) ??
    (await storedPick(ctx, SavedDesignKind.Embed, refs.embedId, refs.embed)) ??
    ''
   );
  },
  write: async (value, row, ctx): Promise<ShowIfResult> => {
   const pick = parsePick(value);
   const data: Record<string, string | null> = {
    [columns.embed]: null,
    [idColumn(columns.embed)]: null,
    [columns.components]: null,
    [idColumn(columns.components)]: null,
   };

   if (pick) {
    const saved = await byId(ctx, pick.kind, pick.id);
    if (!saved) {
     const { base } = await ctx.plugin.t(ctx.guildId);
     return { ok: false, reason: base.savedDesigns.notFound() };
    }

    const size = 'components' in saved ? sizeOf(saved.components) : 0;
    const limit = messageComponentLimit - reserve;
    if (size > limit) {
     const { base } = await ctx.plugin.t(ctx.guildId);
     return {
      ok: false,
      reason: base.savedDesigns.tooLargeReason({ count: String(size), limit: String(limit) }),
     };
    }

    const column = pick.kind === SavedDesignKind.Embed ? columns.embed : columns.components;
    data[column] = saved.name;
    data[idColumn(column)] = String(saved.id);
   }

   await (ctx.client.db.client as unknown as Record<string, SettingsDelegate>)[table]?.updateMany({
    where: { id: row.id, guild: ctx.guildId },
    data,
   });

   return { ok: true };
  },
 },
});

const designWhere = (guild: string, id: string | null, name: string | null) =>
 id && designIdPattern.test(id) ? { guild, id } : name ? { guild, name } : null;

export const resolveSavedContent = async function (
 this: Client,
 guildId: string,
 refs: SavedDesignRefs,
): Promise<SavedContent | null> {
 const componentsWhere = designWhere(guildId, refs.componentsId, refs.components);
 if (componentsWhere) {
  const saved = await this.db.client.customComponents.findFirst({ where: componentsWhere });

  if (saved?.components) {
   return { components: saved.components as unknown as APIMessageTopLevelComponent[] };
  }
 }

 const embedWhere = designWhere(guildId, refs.embedId, refs.embed);
 if (embedWhere) {
  const saved = await this.db.client.customEmbed.findFirst({ where: embedWhere });
  if (saved?.embed) return { embed: saved.embed as APIEmbed };
 }

 return null;
};

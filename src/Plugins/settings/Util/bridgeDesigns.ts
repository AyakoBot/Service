import type { BridgeDesign, BridgeDesignJson, BridgeDesignUse } from '@ayako/utility';
import { EmbedBuilder } from '@discordjs/builders';
import {
 MessageFlags,
 type APIEmbed,
 type APIMessageTopLevelComponent,
} from 'discord-api-types/v10';

import { PluginName } from '../../../Classes/abstracts/Plugin.js';
import { designUsers } from '../../../Util/designUsage.js';
import { encodeMediaPlaceholders } from '../../../Util/mediaPlaceholders.js';
import { designIdPattern, SavedDesignKind } from '../../../Util/savedRef.js';
import CustomComponents from '../../componentBuilder/CustomComponents.js';
import type ComponentBuilderPlugin from '../../componentBuilder/Plugin.js';
import { applyErrorText } from '../../componentBuilder/Util/applyErrorText.js';
import { isSendable as isTreeSendable } from '../../componentBuilder/Util/builderState.js';
import {
 locateTreeError,
 type BoundCheck,
 type TreeError,
 type WipTree,
} from '../../componentBuilder/Util/componentTree.js';
import CustomEmbed from '../../embedBuilder/CustomEmbed.js';
import type EmbedBuilderPlugin from '../../embedBuilder/Plugin.js';
import { embedProblemText } from '../../embedBuilder/Util/applyErrorText.js';
import {
 embedProblem,
 isEmbedShape,
 isSendable as isEmbedSendable,
 withoutNulls,
 type EmbedProblem,
} from '../../embedBuilder/Util/builderState.js';
import type SettingsPlugin from '../Plugin.js';

import { BridgeError, liveSchema } from './bridgeGuard.js';

type DesignArgs = { guildId: string; setting: string; rowId: string };

interface StoredDesign {
 guild: string;
 design: BridgeDesign;
}

interface MessageBody {
 content?: string;
 embeds?: APIEmbed[];
 components?: APIMessageTopLevelComponent[];
 flags?: MessageFlags;
}

export interface SendPayload {
 body: MessageBody;
 edit: Omit<MessageBody, 'content'> & { content?: string | null };
 webhookQuery: { with_components?: boolean };
 v2: boolean;
 mismatch: string;
}

type Sendable = (this: SettingsPlugin, guildId: string, json: BridgeDesignJson) => boolean;

interface DesignTable {
 kind: SavedDesignKind;
 find: (this: SettingsPlugin, id: string) => Promise<StoredDesign | null>;
 check: (this: SettingsPlugin, guildId: string, json: unknown) => Promise<BridgeDesignJson>;
 sendable: Sendable;
 write: (
  this: SettingsPlugin,
  guildId: string,
  id: string,
  json: BridgeDesignJson,
 ) => Promise<BridgeDesign>;
 payload: (
  this: SettingsPlugin,
  guildId: string,
  json: BridgeDesignJson,
  content?: string,
 ) => Promise<SendPayload>;
}

const CONTENT_LIMIT = 2000;

const toDesign = (row: { id: unknown; name: string }, json: unknown): BridgeDesign => ({
 id: String(row.id),
 name: row.name,
 json: (json ?? null) as BridgeDesignJson | null,
});

export const embedBuilderOf = function (this: SettingsPlugin, guildId: string): EmbedBuilderPlugin {
 return liveSchema.call(this, guildId, PluginName.EmbedBuilder).plugin as EmbedBuilderPlugin;
};

export const componentBuilderOf = function (
 this: SettingsPlugin,
 guildId: string,
): ComponentBuilderPlugin {
 return liveSchema.call(this, guildId, PluginName.ComponentBuilder)
  .plugin as ComponentBuilderPlugin;
};

const checkedEmbed = (json: unknown): { embed: APIEmbed; problem: EmbedProblem | null } | null => {
 try {
  const present = withoutNulls(json);
  if (!isEmbedShape(present)) return null;
  const embed = encodeMediaPlaceholders(present);
  new EmbedBuilder(embed).toJSON();
  return { embed, problem: embedProblem(embed) };
 } catch {
  return null;
 }
};

const checkedTree = (
 json: unknown,
 isBound: BoundCheck,
): { tree: WipTree; error: TreeError | null } | null => {
 if (!Array.isArray(json)) return null;
 try {
  const tree = encodeMediaPlaceholders(json as WipTree);
  return { tree, error: locateTreeError(tree, isBound) };
 } catch {
  return null;
 }
};

const embedSendable: Sendable = (_guildId, json) => isEmbedSendable(json as APIEmbed);

const treeSendable: Sendable = function (guildId, json) {
 return isTreeSendable(json as WipTree, componentBuilderOf.call(this, guildId).bindings.claims);
};

const designTables: Partial<Record<PluginName, DesignTable>> = {
 [PluginName.EmbedBuilder]: {
  kind: SavedDesignKind.Embed,
  async find(id) {
   const row = await CustomEmbed.byId(this.client, id);
   return row && { guild: row.guild, design: toDesign(row, row.embed) };
  },
  async check(guildId, json) {
   const t = await embedBuilderOf.call(this, guildId).t(guildId);
   const checked = checkedEmbed(json);
   if (!checked) throw new BridgeError(422, t.errors.invalidJson());
   if (checked.problem) throw new BridgeError(422, embedProblemText(t, checked.problem));
   return checked.embed;
  },
  sendable: embedSendable,
  async write(guildId, id, json) {
   const row = await new CustomEmbed(this.client, guildId, id).setEmbed(json as APIEmbed);
   return toDesign(row, row.embed);
  },
  async payload(guildId, json, content) {
   if ((content?.length ?? 0) > CONTENT_LIMIT) {
    throw new BridgeError(422, `Text can be at most ${CONTENT_LIMIT} characters`);
   }
   const text = content?.trim() ? content : undefined;
   const embeds = embedSendable.call(this, guildId, json) ? [json as APIEmbed] : [];
   if (!embeds.length && !text) {
    throw new BridgeError(422, 'Add some content or text before sending');
   }
   const t = await embedBuilderOf.call(this, guildId).t(guildId);
   return {
    body: { ...(text ? { content: text } : {}), embeds },
    edit: { content: text ?? null, embeds },
    webhookQuery: {},
    v2: false,
    mismatch: t.errors.isComponentsV2(),
   };
  },
 },
 [PluginName.ComponentBuilder]: {
  kind: SavedDesignKind.Components,
  async find(id) {
   const row = await CustomComponents.byId(this.client, id);
   return row && { guild: row.guild, design: toDesign(row, row.components) };
  },
  async check(guildId, json) {
   const plugin = componentBuilderOf.call(this, guildId);
   const t = await plugin.t(guildId);
   const checked = checkedTree(json, plugin.bindings.claims);
   if (!checked) throw new BridgeError(422, t.errors.invalidJson());
   if (checked.error) {
    throw new BridgeError(422, applyErrorText(t, checked.error.code), checked.error.path);
   }
   return checked.tree;
  },
  sendable: treeSendable,
  async write(guildId, id, json) {
   const row = await new CustomComponents(this.client, guildId, id).setComponents(json as WipTree);
   return toDesign(row, row.components);
  },
  async payload(guildId, json, content) {
   if (content?.trim()) throw new BridgeError(422, 'Text cannot be sent with Components V2');
   if (!treeSendable.call(this, guildId, json)) {
    throw new BridgeError(422, 'Add some content before sending');
   }
   const t = await componentBuilderOf.call(this, guildId).t(guildId);
   const body = {
    components: json as APIMessageTopLevelComponent[],
    flags: MessageFlags.IsComponentsV2,
   };
   return {
    body,
    edit: { ...body, content: null, embeds: [] },
    webhookQuery: { with_components: true },
    v2: true,
    mismatch: t.errors.notComponentsV2(),
   };
  },
 },
};

export const designTableOf = (setting: string): DesignTable => {
 const table = Object.hasOwn(designTables, setting)
  ? designTables[setting as PluginName]
  : undefined;
 if (!table) throw new BridgeError(404, 'Unknown setting');
 return table;
};

const storedDesign = async function (
 this: SettingsPlugin,
 { guildId, setting, rowId }: DesignArgs,
): Promise<{ table: DesignTable; design: BridgeDesign }> {
 const table = designTableOf(setting);
 liveSchema.call(this, guildId, setting);

 const found = designIdPattern.test(rowId) ? await table.find.call(this, rowId) : null;
 if (found?.guild !== guildId) throw new BridgeError(404, 'Unknown design');
 return { table, design: found.design };
};

export const checkDesign = async function (
 this: SettingsPlugin,
 guildId: string,
 setting: string,
 json: unknown,
): Promise<BridgeDesignJson> {
 return designTableOf(setting).check.call(this, guildId, json);
};

export async function getDesign(this: SettingsPlugin, args: DesignArgs): Promise<BridgeDesign> {
 return (await storedDesign.call(this, args)).design;
}

export async function usedBy(this: SettingsPlugin, args: DesignArgs): Promise<BridgeDesignUse[]> {
 const { table, design } = await storedDesign.call(this, args);
 return designUsers.call(this.client, args.guildId, table.kind, design);
}

export async function setDesign(
 this: SettingsPlugin,
 args: DesignArgs & { json: unknown },
): Promise<BridgeDesign> {
 const { table } = await storedDesign.call(this, args);
 if (args.json === null) {
  throw new BridgeError(422, 'Nothing to save, delete the design instead');
 }

 const json = await checkDesign.call(this, args.guildId, args.setting, args.json);
 if (!table.sendable.call(this, args.guildId, json)) {
  throw new BridgeError(422, 'Add some content before saving');
 }
 return table.write.call(this, args.guildId, args.rowId, json);
}

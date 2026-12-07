import { filterWritableRoles, RoleWriteVerdict } from '../../../Util/roleHierarchy.js';
import type BoostersPlugin from '../Plugin.js';
import type { BoostersTranslator } from '../Plugin.js';

type RejectionVerdict = Exclude<RoleWriteVerdict, RoleWriteVerdict.Ok>;

export interface ConfigRolePartition {
 ok: string[];
 reasons: string | null;
}

const verdictText: Record<RejectionVerdict, (t: BoostersTranslator, role: string) => string> = {
 [RoleWriteVerdict.Missing]: (t, role) => t.errors.roleMissing({ role }),
 [RoleWriteVerdict.Everyone]: (t, role) => t.errors.roleEveryone({ role }),
 [RoleWriteVerdict.Managed]: (t, role) => t.errors.roleManaged({ role }),
 [RoleWriteVerdict.AboveBot]: (t, role) => t.errors.roleAboveBot({ role }),
 [RoleWriteVerdict.AboveExecutor]: (t, role) => t.errors.roleAboveExecutor({ role }),
 [RoleWriteVerdict.BotMissingPermission]: (t) => t.errors.botMissingManageRoles(),
};

const describeRejections = (
 t: BoostersTranslator,
 rejected: Map<string, RoleWriteVerdict>,
): string =>
 [...rejected]
  .flatMap(([roleId, verdict]) =>
   (verdict === RoleWriteVerdict.Ok ? [] : [verdictText[verdict](t, `<@&${roleId}>`)]),
  )
  .join(' ');

export const partitionConfigRoles = async function (
 this: BoostersPlugin,
 guildId: string,
 roleIds: string[],
 t: BoostersTranslator,
): Promise<ConfigRolePartition> {
 if (!roleIds.length) return { ok: roleIds, reasons: null };

 const api = await this.getAPI(guildId);
 const partition = await filterWritableRoles.call(this.client, {
  guildId,
  botId: api.botId,
  roleIds,
 });

 return {
  ok: partition.ok,
  reasons: partition.rejected.size ? describeRejections(t, partition.rejected) || null : null,
 };
};

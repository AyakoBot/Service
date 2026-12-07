import { RoleLifetime, TierBasis, type BoosterRole } from '@ayako/database';

import { EmoteName } from '../../../Classes/EmoteName.js';
import { EditorType } from '../../settings/EditorType.js';
import {
 FieldArity,
 type FieldTransform,
 type SettingsSchemaDef,
 type ShowIfResult,
} from '../../settings/SettingsSchema.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import type BoostersPlugin from '../Plugin.js';
import type { BoostersTranslator } from '../Plugin.js';
import { partitionConfigRoles } from '../Util/configRoles.js';
import { tierLabel } from '../Util/thresholdText.js';

const wholeDays = (value: unknown): ShowIfResult => ({
 ok: Number.isSafeInteger(value) && (value as number) >= 0,
 reason: en.errors.invalidDays,
});

const writableRoles: FieldTransform = async (value, ctx) => {
 const plugin = ctx.plugin as BoostersPlugin;
 const t = await plugin.t(ctx.guildId);
 const ids = (value as unknown[]).map(String);
 const { reasons } = await partitionConfigRoles.call(plugin, ctx.guildId, ids, t);

 return reasons ? { error: reasons } : { value };
};

const tiersSchema: SettingsSchemaDef = {
 table: 'boosterRole',
 rowKey: 'id',
 multiRow: true,
 title: (t: BoostersTranslator) => t.editors.tiers.title(),
 rowLabel: (t: BoostersTranslator, row: BoosterRole) => tierLabel(row, t),
 groups: [
  {
   id: 'tiers',
   label: (t: BoostersTranslator) => t.editors.tiers.title(),
   description: (t: BoostersTranslator) => t.settings.sections.tierNote(),
   emote: EmoteName.BoosterRole,
   fields: [
    {
     column: 'days',
     editor: EditorType.Number,
     emote: EmoteName.Number,
     validate: wholeDays,
     label: (t: BoostersTranslator) => t.editors.tiers.threshold(),
     description: (t: BoostersTranslator) => t.editors.tiers.daysHint(),
    },
    {
     column: 'roles',
     editor: EditorType.Roles,
     emote: EmoteName.Role,
     arity: FieldArity.Multi,
     transform: writableRoles,
     label: (t: BoostersTranslator) => t.base.t.Roles(),
     description: (t: BoostersTranslator) => t.editors.tiers.rolesHint(),
    },
    {
     column: 'basis',
     editor: EditorType.RoleMode,
     emote: EmoteName.Calendar,
     label: (t: BoostersTranslator) => t.editors.tiers.counting(),
     options: Object.values(TierBasis).map((value) => ({
      value,
      label: (t: BoostersTranslator) => t.editors.tiers.basis[value](),
     })),
    },
    {
     column: 'lifetime',
     editor: EditorType.RoleMode,
     emote: EmoteName.Timer,
     label: (t: BoostersTranslator) => t.editors.tiers.roleLifetime(),
     options: Object.values(RoleLifetime).map((value) => ({
      value,
      label: (t: BoostersTranslator) => t.editors.tiers.lifetimeButton[value](),
     })),
    },
   ],
  },
 ],
} satisfies SettingsSchemaDef<BoosterRole, BoostersTranslator>;

export default tiersSchema;

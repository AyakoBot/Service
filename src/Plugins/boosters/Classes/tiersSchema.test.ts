import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RoleLifetime, TierBasis } from '@ayako/database';
import { PermissionFlagsBits } from 'discord-api-types/v10';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import createTranslator from '../../../Util/translator.js';
import {
 assertSchemaValid,
 FieldArity,
 type SettingsFieldDef,
 type TransformContext,
} from '../../settings/SettingsSchema.js';
import en from '../Language/en-GB.json' with { type: 'json' };
import BoostersPlugin from '../Plugin.js';

import { BoostersSettingName } from './Commands.js';
import tiersSchema from './tiersSchema.js';

const G = '1';
const BOT = 'bot';

const fieldOf = (column: string) =>
 tiersSchema.groups.flatMap((group) => group.fields).find((f) => f.column === column) as
  | SettingsFieldDef
  | undefined;

const role = (id: string, position: number, permissions = 0n) => ({
 id,
 position,
 managed: false,
 permissions: String(permissions),
});

const t = { ...createTranslator(en), base: createTranslator(base) };

const makeCtx = () => {
 const roles = [
  role(G, 0),
  role('low', 1),
  role('botRole', 5, PermissionFlagsBits.ManageRoles),
  role('high', 9),
 ];
 const botMember = { user_id: BOT, roles: ['botRole'], communication_disabled_until: null };
 const cache = {
  roles: { getAll: async () => roles },
  guilds: { get: async () => ({ id: G, owner_id: 'owner' }) },
  members: { get: async (_guildId: string, userId: string) => (userId === BOT ? botMember : null) },
 };
 const client = { cache };
 const plugin = { client, getAPI: async () => ({ botId: BOT }), t: async () => t };

 return { client, plugin, guildId: G, rowId: 'tier' } as unknown as TransformContext;
};

test('the tier schema is valid and registered on the plugin', () => {
 assert.doesNotThrow(() => assertSchemaValid(tiersSchema));

 const plugin = new BoostersPlugin({ cache: { on: () => undefined } } as never);
 assert.equal(plugin.extraSchemas?.[BoostersSettingName.Tiers], tiersSchema);
 assert.equal(BoostersSettingName.Tiers, 'booster-tiers');
 assert.equal(tiersSchema.table, 'boosterRole');
 assert.equal(tiersSchema.multiRow, true);
 assert.equal(fieldOf('roles')?.arity, FieldArity.Multi);
});

test('refuses a role above the bot', async () => {
 const result = await fieldOf('roles')?.transform?.(['low', 'high'], makeCtx());

 assert.deepEqual(result, { error: '<@&high> is above my highest Role.' });
});

test('passes a writable role set unchanged', async () => {
 const value = ['low'];
 const result = await fieldOf('roles')?.transform?.(value, makeCtx());

 assert.ok(result && 'value' in result);
 assert.equal(result.value, value);
 assert.deepEqual(await fieldOf('roles')?.transform?.([], makeCtx()), { value: [] });
});

test('days must be a whole number of 0 or more', () => {
 const validate = fieldOf('days')?.validate;
 const refused = { ok: false, reason: en.errors.invalidDays };

 assert.deepEqual(validate?.(-1, {}), refused);
 assert.deepEqual(validate?.(1.5, {}), refused);
 assert.deepEqual(validate?.(null, {}), refused);
 assert.equal(validate?.(0, {}).ok, true);
 assert.equal(validate?.(90, {}).ok, true);
});

test('basis and lifetime offer their enum values', () => {
 const values = (column: string) => {
  const options = fieldOf(column)?.options;
  return Array.isArray(options) ? options.map((option) => option.value) : null;
 };

 assert.deepEqual(values('basis'), Object.values(TierBasis));
 assert.deepEqual(values('lifetime'), Object.values(RoleLifetime));
});

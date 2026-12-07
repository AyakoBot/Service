import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { EditorType } from '../../settings/EditorType.js';
import { FieldArity } from '../../settings/SettingsSchema.js';

import settingsSchema from './settingsSchema.js';

const fields = settingsSchema.groups.flatMap((group) => group.fields);

describe('suggestions settings schema', () => {
 it('stores every role and user list as a multi value', () => {
  const lists = fields.filter((f) => f.editor === EditorType.Roles || f.editor === EditorType.Users);

  assert.equal(lists.length, 7);
  lists.forEach((f) => assert.equal(f.arity, FieldArity.Multi, f.column));
 });

 it('offers a saved design and a secret custom bot token', () => {
  const design = fields.find((f) => f.column === 'design');
  const token = fields.find((f) => f.column === 'botToken');

  assert.equal(design?.editor, EditorType.SavedDesign);
  assert.ok(design?.virtual);
  assert.equal(token?.editor, EditorType.BotToken);
  assert.equal(token?.secret, true);
 });
});

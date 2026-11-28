import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import createTranslator from '../../../Util/translator.js';
import { MenuAction } from '../Classes/Routes.js';
import en from '../Language/en-GB.json' with { type: 'json' };

import type { ConfessionsTranslator } from './container.js';
import { actionPicker } from './forms.js';

const t = {
 ...createTranslator(en),
 base: createTranslator(base),
} as unknown as ConfessionsTranslator;

const route = (name: string, ...args: string[]) => [name, ...args].join('_');

const values = (actions: MenuAction[]): string[] =>
 actionPicker(t, route, 'c1', actions)
  .toJSON()
  .components.flatMap((menu) => ('options' in menu ? menu.options.map((o) => o.value) : []));

describe('actionPicker', () => {
 it('keeps the moderator choices in their usual order', () => {
  const moderator = [MenuAction.Ban, MenuAction.Report, MenuAction.Reveal];

  assert.deepEqual(values(moderator), moderator);
 });

 it('offers exactly the actions it is given', () => {
  assert.deepEqual(values([MenuAction.Reply, MenuAction.Delete]), [
   MenuAction.Reply,
   MenuAction.Delete,
  ]);
  assert.deepEqual(values([MenuAction.Reply, MenuAction.Report]), [
   MenuAction.Reply,
   MenuAction.Report,
  ]);
 });
});

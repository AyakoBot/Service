import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { GiveawaySetting } from '@ayako/database';

import { fromRow } from './giveawayDefaults.js';

const row = (dmWinners: boolean) => ({ dmWinners }) as unknown as GiveawaySetting;

describe('fromRow dmWinners', () => {
 it('does not DM winners without a settings row', () => {
  assert.equal(fromRow(null).dmWinners, false);
 });

 it('DMs winners when the row enables it', () => {
  assert.equal(fromRow(row(true)).dmWinners, true);
 });

 it('does not DM winners when the row disables it', () => {
  assert.equal(fromRow(row(false)).dmWinners, false);
 });
});

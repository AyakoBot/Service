import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ConfessionAnonymity } from '@ayako/database';

import base from '../../../Languages/en-GB.json' with { type: 'json' };
import createTranslator from '../../../Util/translator.js';
import { ConfessionsRoute, MenuAction } from '../Classes/Routes.js';
import en from '../Language/en-GB.json' with { type: 'json' };

import { buildPost, menuButton, postButtons, type ConfessionsTranslator } from './container.js';
import { MenuPath, carriesButton, menuPath, pickerActions } from './menu.js';

const t = {
 ...createTranslator(en),
 base: createTranslator(base),
} as unknown as ConfessionsTranslator;

const route = (name: string, ...args: string[]) => [name, ...args].join('_');

const view = {
 number: 1,
 numbered: true,
 content: 'I ate the last cookie',
 media: null,
 anonymity: ConfessionAnonymity.Unmaskable,
};

const post = (replies: boolean, embed: boolean) =>
 buildPost(
  t,
  view,
  embed ? { embed: { description: '{{confession}}' } } : null,
  { confession: view.content, number: '1' },
  {
   menu: menuButton(route, 'c1', { name: 'menu' }),
   buttons: postButtons(t, route, { submitButton: true, replies }, 'c1'),
  },
 ).components;

describe('confession menu decision', () => {
 it('sends the author straight to deletion, even when they are a reviewer', () => {
  assert.equal(menuPath(true, false), MenuPath.Delete);
  assert.equal(menuPath(true, true), MenuPath.Delete);
 });

 it('offers a reviewer who is not the author the moderator choice', () => {
  assert.equal(menuPath(false, true), MenuPath.Moderate);
 });

 it('sends everyone else straight to the report form', () => {
  assert.equal(menuPath(false, false), MenuPath.Report);
 });
});

describe('confession menu actions', () => {
 it('keeps one action for the author and for members while the post has its Reply button', () => {
  assert.deepEqual(pickerActions(MenuPath.Delete, true, false), [MenuAction.Delete]);
  assert.deepEqual(pickerActions(MenuPath.Report, true, false), [MenuAction.Report]);
 });

 it('gives reviewers ban and report, plus reveal when the author can be revealed', () => {
  assert.deepEqual(pickerActions(MenuPath.Moderate, true, false), [
   MenuAction.Ban,
   MenuAction.Report,
   MenuAction.Reveal,
  ]);
  assert.deepEqual(pickerActions(MenuPath.Moderate, false, false), [
   MenuAction.Ban,
   MenuAction.Report,
  ]);
 });

 it('puts Reply first on a post without a Reply button', () => {
  assert.deepEqual(pickerActions(MenuPath.Delete, false, true), [
   MenuAction.Reply,
   MenuAction.Delete,
  ]);
  assert.deepEqual(pickerActions(MenuPath.Report, false, true), [
   MenuAction.Reply,
   MenuAction.Report,
  ]);
  assert.deepEqual(pickerActions(MenuPath.Moderate, false, true), [
   MenuAction.Reply,
   MenuAction.Ban,
   MenuAction.Report,
  ]);
 });
});

describe('reply button detection', () => {
 const reply = route(ConfessionsRoute.Reply, 'c1');

 it('finds the Reply button on a default post and on a saved embed design', () => {
  assert.equal(carriesButton(post(true, false), reply), true);
  assert.equal(carriesButton(post(true, true), reply), true);
 });

 it('finds nothing on a post published while replies were off', () => {
  assert.equal(carriesButton(post(false, false), reply), false);
  assert.equal(carriesButton(post(false, true), reply), false);
  assert.equal(carriesButton(undefined, reply), false);
 });

 it('ignores the Reply button of another confession', () => {
  assert.equal(carriesButton(post(true, false), route(ConfessionsRoute.Reply, 'c2')), false);
 });
});

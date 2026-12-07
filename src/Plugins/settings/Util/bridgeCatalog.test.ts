import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MessagePlaceholder } from '../../../Util/messagePlaceholders.js';

import { replyTo } from './bridge.js';
import { bindings, placeholders } from './bridgeCatalog.js';

type Row = Record<string, unknown>;

const componentSetting = 'component-builder';

const plugin = (name: string, settingName: string, extra: Row = {}, live = true) => ({
 name,
 settingName,
 isLiveFor: (guildId: string) => live && guildId === 'g1',
 ...extra,
});

const fakeOf = (plugins: (Row & { settingName: string })[]) =>
 ({
  client: { plugins },
  resolveSchema: (setting: string) => {
   const found = plugins.find((p) => p.settingName === setting);
   return found ? { plugin: found, schema: {} } : null;
  },
 }) as never;

test('placeholders lists live plugins with their setting and media placeholders', async () => {
 const fake = fakeOf([
  plugin('Welcome', 'welcome', {
   placeholders: [
    MessagePlaceholder.User,
    MessagePlaceholder.UserAvatar,
    MessagePlaceholder.Gif,
    MessagePlaceholder.Prize,
   ],
  }),
  plugin('Hidden', 'hidden', { placeholders: [MessagePlaceholder.User] }, false),
  plugin('Help', 'help', { placeholders: [] }),
 ]);

 assert.deepEqual(await placeholders.call(fake, 'g1'), [
  {
   setting: 'welcome',
   name: 'Welcome',
   placeholders: ['user', 'useravatar', 'gif', 'prize'],
   media: ['useravatar', 'gif'],
  },
 ]);
});

const economy = plugin('Economy', 'economy', {
 buttonActions: [
  { route: 'economy/balance', label: async (guildId: string) => `Balance ${guildId}` },
  { route: 'economy/shopBuy', label: async () => 'Buy', choices: async () => [] },
 ],
});

const builder = (live = true) =>
 plugin(
  'Component Builder',
  componentSetting,
  {
   bindings: {
    systems: (guildId: string) => (guildId === 'g1' ? [economy] : []),
    choices: async (_guildId: string, bound: { action: { route: string } }) =>
     bound.action.route === 'economy/shopBuy' ? [{ label: 'Role', value: 'r1' }] : [],
   },
  },
  live,
 );

test('bindings gives choices only to actions that have them', async () => {
 const out = await bindings.call(fakeOf([builder(), economy]), 'g1');

 assert.deepEqual(out, [
  {
   setting: 'economy',
   name: 'Economy',
   actions: [
    { route: 'economy/balance', label: 'Balance g1' },
    { route: 'economy/shopBuy', label: 'Buy', choices: [{ label: 'Role', value: 'r1' }] },
   ],
  },
 ]);
 assert.equal(out[0].actions[0].choices, undefined);
});

test('bindings answers 404 when the component builder is not live', async () => {
 await assert.rejects(bindings.call(fakeOf([builder(false), economy]), 'g1'), {
  status: 404,
 });
});

test('the bridge dispatches placeholders and bindings', async () => {
 const fake = fakeOf([
  plugin('Welcome', 'welcome', { placeholders: [MessagePlaceholder.User] }),
  builder(),
  economy,
 ]);
 const request = { guildId: 'g1', userId: 'u1' };

 assert.deepEqual(await replyTo.call(fake, { ...request, id: 'p', op: 'placeholders' }, 'p'), {
  id: 'p',
  ok: true,
  data: await placeholders.call(fake, 'g1'),
 });
 assert.deepEqual(await replyTo.call(fake, { ...request, id: 'b', op: 'bindings' }, 'b'), {
  id: 'b',
  ok: true,
  data: await bindings.call(fake, 'g1'),
 });
});

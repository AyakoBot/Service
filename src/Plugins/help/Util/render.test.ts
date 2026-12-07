import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
 ActionRowBuilder,
 ButtonBuilder,
 ContainerBuilder,
 SectionBuilder,
 SeparatorBuilder,
 TextDisplayBuilder,
} from '@discordjs/builders';
import { RequestHandlerError } from '@ayako/api';
import { ButtonStyle, ComponentType, MessageFlags } from 'discord-api-types/v10';

import { RespondMode } from '../../../Util/respondMode.js';
import { HelpOptionKind, type HelpCommandView } from '../Classes/HelpTypes.js';
import { HelpRoute } from '../Classes/Routes.js';
import {
 breadcrumb,
 card,
 deferredPanel,
 detailsButton,
 navRow,
 optionLines,
 staticCopy,
 usageLine,
 type ViewContext,
} from './render.js';
import { stubPlugin } from './helpFixture.js';

const cmd = { id: '1', application_id: '2', token: 't', type: 2, guild_id: '9' } as never;

interface EditBody {
 flags: number;
 components: { type: number; components?: { content?: string }[] }[];
}

const setup = () => {
 const stub = stubPlugin();
 const order = () => stub.calls.map((call) => call.name);
 const argsOf = (name: string) => stub.calls.find((call) => call.name === name)!.args;

 return { ...stub, order, argsOf };
};

test('a command panel is deferred before it is built, then edited in', async () => {
 const { plugin, calls, order, argsOf } = setup();

 await deferredPanel.call(plugin, cmd, true, RespondMode.Reply, async () => {
  calls.push({ name: 'build', args: [] });
  return [new ContainerBuilder()];
 });

 assert.deepEqual(order(), ['defer', 'build', 'edit']);

 const [, , deferBody] = argsOf('defer') as [string, string, { flags: number }];
 assert.equal(deferBody.flags, MessageFlags.Ephemeral);

 const [appId, token, messageId, body] = argsOf('edit') as [string, string, string, EditBody];
 assert.equal(appId, '2');
 assert.equal(token, 't');
 assert.equal(messageId, '@original');
 assert.equal(body.flags, MessageFlags.IsComponentsV2);
 assert.equal(body.components.length, 1);
});

test('a public panel is deferred without the ephemeral flag', async () => {
 const { plugin, argsOf } = setup();

 await deferredPanel.call(plugin, cmd, false, RespondMode.Reply, async () => [
  new ContainerBuilder(),
 ]);

 const [, , deferBody] = argsOf('defer') as [string, string, { flags?: number }];
 assert.equal(deferBody.flags, undefined);
});

test('a click defers as a message update', async () => {
 const { plugin, order } = setup();

 await deferredPanel.call(plugin, cmd, true, RespondMode.Update, async () => [
  new ContainerBuilder(),
 ]);

 assert.deepEqual(order(), ['deferUpdate', 'edit']);
});

test('a failed build edits an error panel in and reports the error', async () => {
 const { plugin, argsOf, errors } = setup();

 await deferredPanel.call(plugin, cmd, true, RespondMode.Update, async () => {
  throw new Error('boom');
 });

 const [, , , body] = argsOf('edit') as [string, string, string, EditBody];
 assert.equal(body.flags, MessageFlags.IsComponentsV2);
 assert.equal(body.components[0]?.type, ComponentType.Container);
 assert.equal(body.components[0]?.components?.[0]?.content, 'An unknown error occurred');
 assert.equal(errors.length, 1);
});

test('a failed edit is reported and replaced by the error panel', async () => {
 const { plugin, calls, errors } = setup();
 const failure = new RequestHandlerError({ guildId: '9' }, 'down');
 const base = plugin.client.getBaseAPI();
 const editMessage = async (...args: unknown[]) => {
  calls.push({ name: 'edit', args });

  return calls.filter((call) => call.name === 'edit').length === 1 ? failure : undefined;
 };
 (plugin.client as unknown as { getBaseAPI: () => unknown }).getBaseAPI = () => ({
  ...base,
  webhooks: { editMessage },
 });

 await deferredPanel.call(plugin, cmd, true, RespondMode.Update, async () => [
  new ContainerBuilder(),
 ]);

 const edits = calls.filter((call) => call.name === 'edit');
 const [, , , body] = edits[1]!.args as [string, string, string, EditBody];

 assert.equal(edits.length, 2);
 assert.equal(body.components[0]?.components?.[0]?.content, 'An unknown error occurred');
 assert.deepEqual(errors, [failure]);
});

const payView = (options: HelpCommandView['options']): HelpCommandView =>
 ({
  name: 'pay',
  path: ['pay'],
  fullName: 'pay',
  description: 'Pay someone',
  leaves: ['pay'],
  options,
 }) as unknown as HelpCommandView;

const option = (
 name: string,
 kind: HelpOptionKind,
 required: boolean,
 description: string,
 choices: string[] | null = null,
): HelpCommandView['options'][number] => ({ name, kind, required, description, choices });

const viewContext = async (): Promise<ViewContext> => {
 const { plugin } = setup();

 return {
  plugin,
  sessionId: 's',
  t: await plugin.t('9'),
  emotes: { prev: { name: '◀' }, next: { name: '▶' } },
 } as unknown as ViewContext;
};

const plainButton = (): ButtonBuilder =>
 new ButtonBuilder().setStyle(ButtonStyle.Secondary).setCustomId('x').setLabel('x');

test('usageLine marks optional options', () => {
 const view = payView([
  option('user', HelpOptionKind.User, false, 'Who'),
  option('amount', HelpOptionKind.Number, true, 'How much'),
 ]);

 assert.equal(usageLine(view), '`/pay amount [user]`');
});

test('optionLines lists kind, requirement, description and choices', async () => {
 const { t } = await viewContext();
 const view = payView([
  option('amount', HelpOptionKind.Number, true, 'How much'),
  option('from', HelpOptionKind.Text, false, 'Where from', ['wallet', 'bank']),
 ]);

 assert.deepEqual(optionLines(t, view), [
  '`amount` · Number · required',
  '-# How much',
  '`from` · Text · optional',
  '-# Where from',
  '-# one of: wallet, bank',
 ]);
});

test('navRow never exceeds five buttons and returns null with nothing to show', async () => {
 const ctx = await viewContext();

 assert.equal(navRow(ctx, {}), null);
 assert.equal(navRow(ctx, { paging: { current: 1, pages: 1 } }), null);

 const row = navRow(ctx, {
  back: true,
  home: true,
  share: true,
  paging: { current: 2, pages: 3 },
  extra: [plainButton()],
 })!.toJSON();

 assert.equal(row.components.length, 5);
 assert.equal(
  (row.components[0] as { custom_id: string }).custom_id,
  ctx.plugin.getRoute(HelpRoute.Back, 's'),
 );

 const short = navRow(ctx, { back: true, home: true, share: true })!.toJSON();
 assert.deepEqual(
  short.components.map((button) => (button as { custom_id: string }).custom_id),
  [HelpRoute.Back, HelpRoute.Home, HelpRoute.Share].map((route) => ctx.plugin.getRoute(route, 's')),
 );
});

test('navRow keeps back, home and paging and drops share and extras past five', async () => {
 const ctx = await viewContext();
 const row = navRow(ctx, {
  back: true,
  home: true,
  share: true,
  paging: { current: 2, pages: 3 },
  extra: [plainButton()],
 })!.toJSON();

 assert.deepEqual(
  row.components.map((button) => (button as { custom_id: string }).custom_id),
  [
   ctx.plugin.getRoute(HelpRoute.Back, 's'),
   ctx.plugin.getRoute(HelpRoute.Home, 's'),
   ctx.plugin.getRoute(HelpRoute.Page, 's', 1),
   ctx.plugin.getRoute(HelpRoute.Page, 's', 2),
   ctx.plugin.getRoute(HelpRoute.Page, 's', 3),
  ],
 );
});

test('breadcrumb, card and the details button carry the session', async () => {
 const ctx = await viewContext();

 assert.equal(breadcrumb(ctx, ['Economy', 'balance']), '-# Help › Economy › balance');

 const details = detailsButton(ctx, 3).toJSON() as { custom_id: string };
 assert.equal(details.custom_id, ctx.plugin.getRoute(HelpRoute.Open, 's', 3));

 const section = card('**/pay**', 'Pay someone', detailsButton(ctx, 0)).toJSON();
 assert.equal(section.components[0]?.content, '**/pay**\nPay someone');
 assert.equal(section.accessory.type, ComponentType.Button);
});

test('staticCopy drops rows and unwraps sections', () => {
 const container = new ContainerBuilder()
  .addSectionComponents(
   new SectionBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent('text'))
    .setButtonAccessory(plainButton()),
  )
  .addSeparatorComponents(new SeparatorBuilder())
  .addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(plainButton()))
  .toJSON();

 const copy = staticCopy(container);

 assert.deepEqual(
  copy.components.map((component) => component.type),
  [ComponentType.TextDisplay, ComponentType.Separator],
 );
 assert.equal((copy.components[0] as { content: string }).content, 'text');
});

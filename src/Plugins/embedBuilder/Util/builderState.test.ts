import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ComponentType } from 'discord-api-types/v10';

import { EmbedProperty } from '../Classes/Properties.js';
import { EmbedBuilderRoute } from '../Classes/Routes.js';

import { blank } from './applyProperty.js';
import {
 buildMarkerUrl,
 getSelectedField,
 getSelectedProperty,
 getWipEmbed,
 isEmbedShape,
 isSendable,
 parseMarker,
 placeholderUrl,
 withinEmbedLimits,
 type BuilderMessageLike,
} from './builderState.js';

const selectRow = (route: string, options: { value: string; selected?: boolean }[]) => ({
 type: ComponentType.ActionRow as const,
 components: [
  {
   type: ComponentType.StringSelect as const,
   custom_id: route,
   options: options.map((o) => ({ label: o.value, value: o.value, default: o.selected })),
  },
 ],
});

test('round-trips the builder marker with webhook identity', () => {
 const url = buildMarkerUrl({ execId: '123', webhookName: 'Ann', webhookAvatar: 'https://a/b' });
 const parsed = parseMarker({ embeds: [{ url }] });
 assert.deepEqual(parsed, { execId: '123', webhookName: 'Ann', webhookAvatar: 'https://a/b' });
});

test('rejects messages without the builder marker', () => {
 assert.equal(parseMarker({ embeds: [{ url: 'https://ayakobot.com/?exec=1' }] }), null);
 assert.equal(parseMarker({ embeds: [{ url: 'not a url' }] }), null);
 assert.equal(parseMarker({ embeds: [] }), null);
});

test('treats the placeholder embed as empty state', () => {
 const msg: BuilderMessageLike = {
  embeds: [
   { url: buildMarkerUrl({ execId: '1' }) },
   { description: 'hint', url: placeholderUrl() },
  ],
 };
 assert.deepEqual(getWipEmbed(msg), {});
});

test('reads the wip embed from the second embed slot', () => {
 const msg: BuilderMessageLike = {
  embeds: [{ url: buildMarkerUrl({ execId: '1' }) }, { title: 'Hello' }],
 };
 assert.deepEqual(getWipEmbed(msg), { title: 'Hello' });
});

test('strips the blank preview description while keeping real content', () => {
 const blanked: BuilderMessageLike = {
  embeds: [
   { url: buildMarkerUrl({ execId: '1' }) },
   { timestamp: '2026-06-13T00:00:00.000Z', description: blank },
  ],
 };
 assert.deepEqual(getWipEmbed(blanked), { timestamp: '2026-06-13T00:00:00.000Z' });

 const real: BuilderMessageLike = {
  embeds: [{ url: buildMarkerUrl({ execId: '1' }) }, { description: 'real' }],
 };
 assert.deepEqual(getWipEmbed(real), { description: 'real' });
});

test('reads selected field and property from select defaults', () => {
 const msg = {
  embeds: [],
  components: [
   selectRow(EmbedBuilderRoute.Property, [
    { value: EmbedProperty.Title },
    { value: EmbedProperty.Description, selected: true },
   ]),
   selectRow(EmbedBuilderRoute.Field, [{ value: '0' }, { value: '1', selected: true }]),
  ],
 } as unknown as BuilderMessageLike;

 assert.equal(getSelectedProperty(msg), EmbedProperty.Description);
 assert.equal(getSelectedField(msg), 1);
});

test('returns null selections when nothing is marked default', () => {
 const msg = {
  embeds: [],
  components: [selectRow(EmbedBuilderRoute.Field, [{ value: 'add' }])],
 } as unknown as BuilderMessageLike;
 assert.equal(getSelectedProperty(msg), null);
 assert.equal(getSelectedField(msg), null);
});

test('isSendable requires at least one visible property', () => {
 assert.equal(isSendable({}), false);
 assert.equal(isSendable({ color: 0xff0000 }), false);
 assert.equal(isSendable({ title: 'x' }), true);
 assert.equal(isSendable({ fields: [{ name: 'a', value: 'b' }] }), true);
 assert.equal(isSendable({ footer: { text: 'f' } }), true);
});

test('withinEmbedLimits enforces the property lengths and field count', () => {
 assert.equal(withinEmbedLimits({ title: 'x'.repeat(257) }), false);
 assert.equal(
  withinEmbedLimits({
   fields: Array.from({ length: 26 }, () => ({ name: 'a', value: 'b' })),
  }),
  false,
 );
 assert.equal(
  withinEmbedLimits({
   title: 'x'.repeat(256),
   description: 'd',
   fields: [{ name: 'a', value: 'b' }],
  }),
  true,
 );
});

test('isEmbedShape refuses wrongly typed embed parts', () => {
 for (const embed of [
  { author: {} },
  { fields: [{}] },
  { fields: 'x' },
  { title: 5 },
  { color: 'red' },
  { color: 0x1000000 },
  { image: { url: 1 } },
  { footer: { text: 'f', icon_url: 2 } },
  [],
  null,
 ]) {
  assert.equal(isEmbedShape(embed), false, JSON.stringify(embed));
 }
 assert.equal(
  isEmbedShape({
   title: 't',
   color: 0xff0000,
   author: { name: 'a', icon_url: 'https://a.b/c.png' },
   fields: [{ name: 'n', value: 'v', inline: true }],
   image: { url: '{{gif}}' },
  }),
  true,
 );
});

test('withinEmbedLimits enforces the 6000 character total', () => {
 const fields = (rest: number) => [
  { name: 'n', value: 'v'.repeat(1024) },
  { name: 'n', value: 'v'.repeat(rest) },
 ];
 assert.equal(withinEmbedLimits({ description: 'd'.repeat(4096), fields: fields(878) }), true);
 assert.equal(withinEmbedLimits({ description: 'd'.repeat(4096), fields: fields(879) }), false);
});

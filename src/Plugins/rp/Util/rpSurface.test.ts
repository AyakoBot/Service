import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GifSize } from '@ayako/database';
import {
 ButtonStyle,
 ComponentType,
 MessageFlags,
 type APIContainerComponent,
 type APIMessageTopLevelComponent,
} from 'discord-api-types/v10';

import { RPRoute } from '../Classes/Routes.js';

import {
 formatForNew,
 formatForSize,
 formatOfMessage,
 previousLinks,
 renderSurface,
 RPFormat,
 type RPDesign,
 type RPReplyRow,
} from './rpSurface.js';

const row: RPReplyRow = {
 type: ComponentType.ActionRow,
 components: [
  {
   type: ComponentType.Button,
   style: ButtonStyle.Primary,
   label: 'Pat',
   custom_id: 'rp/react_pat_x',
  },
 ],
};
const link = { text: 'a hugs b', source: 'Some Anime', gif: 'https://gif.example/x.gif' };
const base = { link, size: GifSize.Thumbnail, sourceLabel: 'Source:', mention: '<@2>', row };

const oldContainer = (content: string): APIContainerComponent => ({
 type: ComponentType.Container,
 components: [{ type: ComponentType.TextDisplay, content }, row],
});

const rowCount = (component: APIMessageTopLevelComponent) =>
 component.type === ComponentType.Container
  ? component.components.filter((c) => c.type === ComponentType.ActionRow).length
  : Number(component.type === ComponentType.ActionRow);

test('the small size renders an embed and the large size renders components', () => {
 assert.equal(formatForSize(GifSize.Thumbnail), RPFormat.Embed);
 assert.equal(formatForSize(GifSize.Large), RPFormat.Components);
});

test('a chain keeps the format its message was sent with', () => {
 assert.equal(
  formatOfMessage({ flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }),
  RPFormat.Components,
 );
 assert.equal(formatOfMessage({ flags: 0 }), RPFormat.Embed);
 assert.equal(formatOfMessage({}), RPFormat.Embed);
});

test('an embed link shows the gif as a thumbnail with the source in the footer', () => {
 const surface = renderSurface({ ...base, format: RPFormat.Embed });
 const [embed] = surface.embeds;

 assert.equal(surface.flags, 0);
 assert.equal(surface.content, '<@2>');
 assert.deepEqual(surface.components, [row]);
 assert.equal(surface.embeds.length, 1);
 assert.equal(embed.description, 'a hugs b');
 assert.deepEqual(embed.thumbnail, { url: link.gif });
 assert.equal(embed.image, undefined);
 assert.deepEqual(embed.footer, { text: 'Source: Some Anime' });
});

test('an embed link without gif or source has neither thumbnail nor footer', () => {
 const [embed] = renderSurface({
  ...base,
  format: RPFormat.Embed,
  link: { text: 'x', source: null, gif: null },
 }).embeds;

 assert.equal(embed.thumbnail, undefined);
 assert.equal(embed.footer, undefined);
});

test('an embed chain on the large size shows the gif as an image', () => {
 const [embed] = renderSurface({ ...base, format: RPFormat.Embed, size: GifSize.Large }).embeds;

 assert.deepEqual(embed.image, { url: link.gif });
 assert.equal(embed.thumbnail, undefined);
});

test('an embed chain puts the new link first, keeps older ones and clears a stale mention', () => {
 const previous = { embeds: [{ description: 'older' }, { description: 'oldest' }] };
 const kept = renderSurface({ ...base, format: RPFormat.Embed, mention: '', previous });
 const dropped = renderSurface({ ...base, format: RPFormat.Embed, previous, dropOldest: true });

 assert.deepEqual(
  kept.embeds.map((e) => e.description),
  ['a hugs b', 'older', 'oldest'],
 );
 assert.equal(kept.content, '');
 assert.deepEqual(
  dropped.embeds.map((e) => e.description),
  ['a hugs b', 'older'],
 );
});

test('a chain stops at nine links', () => {
 const previous = { embeds: Array.from({ length: 12 }, (_v, i) => ({ description: String(i) })) };

 assert.equal(renderSurface({ ...base, format: RPFormat.Embed, previous }).embeds.length, 9);
});

test('a components link uses a gallery and puts the buttons into the last container', () => {
 const previous = {
  components: [
   { type: ComponentType.TextDisplay, content: '<@9>' },
   oldContainer('older'),
   oldContainer('oldest'),
  ] as APIMessageTopLevelComponent[],
 };
 const surface = renderSurface({ ...base, format: RPFormat.Components, previous });
 const [mention, ...containers] = surface.components;
 const fresh = containers[0] as APIContainerComponent;

 assert.equal(surface.flags, MessageFlags.IsComponentsV2);
 assert.equal(surface.content, null);
 assert.deepEqual(surface.embeds, []);
 assert.equal(mention.type, ComponentType.TextDisplay);
 assert.ok(JSON.stringify(mention).includes('<@2>'));
 assert.deepEqual(containers.map(rowCount), [0, 0, 1]);
 assert.ok(JSON.stringify(fresh).includes('-# Source: Some Anime'));
 assert.ok(fresh.components.some((c) => c.type === ComponentType.MediaGallery));
 assert.ok(!fresh.components.some((c) => c.type === ComponentType.Section));
});

test('without a reply row and mention, a components chain is only bare containers', () => {
 const previous = { components: [oldContainer('older')] as APIMessageTopLevelComponent[] };
 const surface = renderSurface({
  ...base,
  format: RPFormat.Components,
  previous,
  row: null,
  mention: '',
 });

 assert.equal(surface.components.length, 2);
 assert.deepEqual(surface.components.map(rowCount), [0, 0]);
});

test('previous links are counted per format', () => {
 assert.equal(previousLinks(RPFormat.Embed, { embeds: [{}, {}] }), 2);
 assert.equal(
  previousLinks(RPFormat.Components, {
   components: [
    { type: ComponentType.TextDisplay, content: '<@1>' },
    oldContainer('a'),
   ] as APIMessageTopLevelComponent[],
  }),
  1,
 );
});

const button = (customId: string, label = customId) => ({
 type: ComponentType.Button as const,
 style: ButtonStyle.Secondary as const,
 label,
 custom_id: customId,
});

const liveRow: RPReplyRow = {
 type: ComponentType.ActionRow,
 components: [button('rp/react_pat_x', 'Pat'), button('rp/react_hug_x', 'Hug'), button('rp/more_x', 'Other')],
};

const slotRow = (...ids: string[]) => ({
 type: ComponentType.ActionRow as const,
 components: ids.map((id) => button(id)),
});

const designOf = (components: APIMessageTopLevelComponent[], gifPlaced = true): RPDesign => ({
 components,
 gifPlaced,
});

const card = (content: string, ...rest: APIContainerComponent['components']): APIContainerComponent => ({
 type: ComponentType.Container,
 components: [{ type: ComponentType.TextDisplay, content }, ...rest],
});

const idsIn = (json: unknown) => [...JSON.stringify(json).matchAll(/"custom_id":"([^"]+)"/g)].map((m) => m[1]);

const designInput = (design: RPDesign) => ({
 ...base,
 format: RPFormat.Components,
 row: liveRow,
 design,
});

test('a saved design decides the format of a new message', () => {
 assert.equal(formatForNew(GifSize.Large, { embed: { description: 'x' }, gifPlaced: true }), RPFormat.Embed);
 assert.equal(formatForNew(GifSize.Thumbnail, designOf([card('x')])), RPFormat.Components);
 assert.equal(formatForNew(GifSize.Large, null), RPFormat.Components);
});

test('design slots inside a container become the live buttons and unused slots disappear', () => {
 const design = designOf([
  card('a hugs b', slotRow(RPRoute.Slot1, RPRoute.Slot2, RPRoute.Slot3, RPRoute.More)),
 ]);
 const surface = renderSurface(designInput(design));
 const [mention, container] = surface.components as [APIMessageTopLevelComponent, APIContainerComponent];

 assert.equal(surface.flags, MessageFlags.IsComponentsV2);
 assert.ok(JSON.stringify(mention).includes('<@2>'));
 assert.equal(surface.components.length, 2);
 assert.deepEqual(idsIn(container), ['rp/react_pat_x', 'rp/react_hug_x', 'rp/more_x']);
 assert.deepEqual(surface.layout, { mention: true, links: [1], row: false });
});

test('a design slot row outside containers moves to the very bottom', () => {
 const design = designOf([card('a hugs b'), slotRow(RPRoute.Slot1, RPRoute.More)]);
 const surface = renderSurface({ ...designInput(design), mention: '' });
 const last = surface.components[surface.components.length - 1];

 assert.equal(last.type, ComponentType.ActionRow);
 assert.deepEqual(idsIn(last), ['rp/react_pat_x', 'rp/more_x']);
 assert.deepEqual(surface.layout, { mention: false, links: [1], row: true });
});

test('a design chain renders every link, strips older ones and keeps the row at the bottom', () => {
 const design = designOf([card('new link'), slotRow(RPRoute.Slot1, RPRoute.More)]);
 const previous = {
  components: [
   { type: ComponentType.TextDisplay, content: '<@9>' },
   card('old link', slotRow('cb_vote', 'cb_other')),
   { type: ComponentType.TextDisplay, content: 'old footer' },
   slotRow('rp/react_pat_old', 'rp/more_old'),
  ] as APIMessageTopLevelComponent[],
 };
 const surface = renderSurface({
  ...designInput(design),
  previous,
  layout: { mention: true, links: [2], row: true },
 });
 const json = JSON.stringify(surface.components);

 assert.ok(json.indexOf('new link') < json.indexOf('old link'));
 assert.ok(json.includes('old footer'));
 assert.ok(!json.includes('<@9>'));
 assert.deepEqual(idsIn(surface.components), ['rp/react_pat_x', 'rp/more_x']);
 assert.equal(surface.components[surface.components.length - 1].type, ComponentType.ActionRow);
 assert.deepEqual(surface.layout, { mention: true, links: [1, 2], row: true });
});

test('a design without the gif placeholder gets the gif appended to the link', () => {
 const withGallery = renderSurface({ ...designInput(designOf([card('x')], false)), mention: '' });
 const without = renderSurface({ ...designInput(designOf([card('x')], true)), mention: '' });

 assert.ok(JSON.stringify(withGallery.components).includes(link.gif));
 assert.ok(!JSON.stringify(without.components).includes(link.gif));
});

test('without live buttons the design slots vanish but link buttons stay', () => {
 const linkButton = { type: ComponentType.Button, style: ButtonStyle.Link, label: 'Site', url: 'https://example.com' };
 const design = designOf([
  card('x', { type: ComponentType.ActionRow, components: [button(RPRoute.Slot1), linkButton] } as never),
 ]);
 const surface = renderSurface({ ...designInput(design), row: null, mention: '' });

 assert.deepEqual(idsIn(surface.components), []);
 assert.ok(JSON.stringify(surface.components).includes('https://example.com'));
});

test('a design chain drops its oldest links to stay within the component budget', () => {
 const bulky = card('x', ...Array.from({ length: 12 }, (_v, i) => ({ type: ComponentType.TextDisplay, content: String(i) })) as never[]);
 const design = designOf([bulky]);
 const previous = { components: [bulky, bulky, bulky, bulky] as APIMessageTopLevelComponent[] };
 const surface = renderSurface({
  ...designInput(design),
  mention: '',
  previous,
  layout: { mention: false, links: [1, 1, 1, 1], row: false },
 });

 assert.ok((surface.layout?.links.length ?? 0) < 5);
 assert.ok(JSON.stringify(surface.components).match(/"type":/g)!.length <= 40);
});

test('an embed design keeps its fields and gets the gif as a thumbnail when it does not place it', () => {
 const surface = renderSurface({
  ...base,
  format: RPFormat.Embed,
  design: { embed: { title: 'RP', description: 'a hugs b' }, gifPlaced: false },
 });
 const [embed] = surface.embeds;

 assert.equal(embed.title, 'RP');
 assert.deepEqual(embed.thumbnail, { url: link.gif });
 assert.deepEqual(surface.components, [row]);
 assert.equal(surface.layout, null);
});

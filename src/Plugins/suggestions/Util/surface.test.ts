import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MessageFlags } from 'discord-api-types/v10';

import type { EmoteSet } from '../../../Classes/EmojiRegistry.js';
import base from '../../../Languages/en-GB.json' with { type: 'json' };
import createTranslator from '../../../Util/translator.js';
import { SuggestionsRoute } from '../Classes/Routes.js';
import en from '../Language/en-GB.json' with { type: 'json' };

import buildSurface, { suggestionVars, type SuggestionView, type Translator } from './surface.js';

const t = { ...createTranslator(en), base: createTranslator(base) } as unknown as Translator;
const emotes = new Proxy({}, { get: () => ({ name: 'icon', id: '1' }) }) as unknown as EmoteSet;
const route = (name: string, ...args: string[]) => [name, ...args].join('_');

const view = (over: Partial<SuggestionView> = {}): SuggestionView => ({
 author: '111',
 authorName: null,
 anon: false,
 content: 'more cats',
 media: [],
 upvotes: 3,
 downvotes: 1,
 verdict: null,
 ...over,
});

const walk = (node: unknown): Record<string, unknown>[] => {
 if (Array.isArray(node)) return node.flatMap(walk);
 if (!node || typeof node !== 'object') return [];
 const record = node as Record<string, unknown>;
 return [record, ...Object.values(record).flatMap(walk)];
};

const ids = (node: unknown) =>
 walk(node)
  .map((n) => n.custom_id)
  .filter((id): id is string => typeof id === 'string');

const text = (node: unknown) =>
 walk(node)
  .map((n) => n.content)
  .filter((c): c is string => typeof c === 'string')
  .join('\n');

describe('buildSurface', () => {
 it('renders the default layout with vote counts on the buttons', () => {
  const surface = buildSurface(t, emotes, route, view(), null, {});

  assert.equal(surface.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(surface.embeds, []);
  assert.match(text(surface.components), /more cats/);
  assert.match(text(surface.components), /<@111>/);
  assert.deepEqual(ids(surface.components), [
   SuggestionsRoute.Up,
   SuggestionsRoute.Down,
   SuggestionsRoute.View,
   SuggestionsRoute.Accept,
   SuggestionsRoute.Reject,
   SuggestionsRoute.Ban,
   SuggestionsRoute.Delete,
  ]);
  const labels = walk(surface.components).map((n) => n.label);
  assert.ok(labels.includes('3'));
  assert.ok(labels.includes('1'));
 });

 it('names an author without an id as text and offers no ban', () => {
  const surface = buildSurface(t, emotes, route, view({ author: '', authorName: 'Mei' }), null, {});

  assert.match(text(surface.components), /Mei/);
  assert.doesNotMatch(text(surface.components), /<@/);
  assert.ok(!ids(surface.components).includes(SuggestionsRoute.Ban));
  assert.ok(ids(surface.components).includes(SuggestionsRoute.Accept));
 });

 it('hides the author of an anonymous suggestion', () => {
  const surface = buildSurface(t, emotes, route, view({ anon: true }), null, {});

  assert.doesNotMatch(text(surface.components), /<@111>/);
 });

 it('keeps only the delete button and shows the verdict once decided', () => {
  const surface = buildSurface(
   t,
   emotes,
   route,
   view({ verdict: { accepted: false, reason: 'too many cats', tldr: 'no' } }),
   null,
   {},
  );

  assert.deepEqual(ids(surface.components), [SuggestionsRoute.Delete]);
  assert.match(text(surface.components), /too many cats/);
  assert.match(text(surface.components), /no/);
 });

 it('fills a components design and appends media and buttons', () => {
  const surface = buildSurface(
   t,
   emotes,
   route,
   view({ media: ['https://cdn.example/a.png'] }),
   { components: [{ type: 10, content: 'Idea: {{suggestion}}' } as never] },
   { suggestion: 'more cats' },
  );

  assert.equal(surface.flags, MessageFlags.IsComponentsV2);
  assert.match(text(surface.components), /Idea: more cats/);
  assert.ok(walk(surface.components).some((n) => n.url === 'https://cdn.example/a.png'));
  assert.ok(ids(surface.components).includes(SuggestionsRoute.Up));
 });

 it('fills an embed design without the components flag', () => {
  const surface = buildSurface(
   t,
   emotes,
   route,
   view({
    media: ['https://cdn.example/a.png'],
    verdict: { accepted: true, reason: null, tldr: null },
   }),
   { embed: { description: '{{suggestion}} by {{user}}' } },
   { suggestion: 'more cats', user: '<@111>' },
  );

  assert.equal(surface.flags, 0);
  assert.equal(surface.embeds[0]?.description, 'more cats by <@111>');
  assert.equal(surface.embeds[0]?.image?.url, 'https://cdn.example/a.png');
  assert.equal(surface.embeds.length, 2);
  assert.deepEqual(ids(surface.components), [SuggestionsRoute.Delete]);
 });
});

describe('suggestionVars', () => {
 it('exposes the suggestion and masks an anonymous author', () => {
  const vars = suggestionVars(t, view({ anon: true }));

  assert.equal(vars.suggestion, 'more cats');
  assert.equal(vars.upvotes, '3');
  assert.equal(vars.downvotes, '1');
  assert.notEqual(vars.user, '<@111>');
 });

 it('names an author without an id by display name', () => {
  assert.equal(suggestionVars(t, view({ author: '', authorName: 'Mei' })).user, 'Mei');
  assert.equal(suggestionVars(t, view({ author: '' })).user, t.base.t.unknownUser());
 });

 it('names the author and the verdict', () => {
  const vars = suggestionVars(t, view({ verdict: { accepted: true, reason: 'ok', tldr: null } }));

  assert.equal(vars.user, '<@111>');
  assert.equal(vars.reason, 'ok');
  assert.equal(vars.status, t.suggestion.accepted());
 });
});

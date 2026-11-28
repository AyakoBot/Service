import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { RMessage } from '@ayako/utility';
import { ContainerBuilder } from '@discordjs/builders';
import {
 ComponentType,
 MessageReferenceType,
 type APIMessageTopLevelComponent,
} from 'discord-api-types/v10';

import { cloneMessageIntoContainer } from './cloneMessageIntoContainer.js';

const image = {
 id: '1',
 filename: 'cat.png',
 size: 1,
 url: 'https://cdn.example/cat.png',
 proxy_url: 'https://cdn.example/cat.png',
 width: 64,
 height: 48,
};

const pdf = {
 id: '2',
 filename: 'notes.pdf',
 size: 1,
 url: 'https://cdn.example/notes.pdf',
 proxy_url: 'https://cdn.example/notes.pdf',
};

const forward = (snapshots: unknown[] | null) =>
 ({
  id: '10',
  channel_id: '20',
  guild_id: '@me',
  author_id: '30',
  content: '',
  timestamp: '2026-11-12T10:00:00.000Z',
  attachments: [],
  embeds: [],
  message_reference: {
   type: MessageReferenceType.Forward,
   channel_id: '40',
   guild_id: '50',
   message_id: '60',
  },
  message_snapshots: snapshots,
 }) as unknown as RMessage;

const snapshot = {
 message: {
  content: 'line one\nline two',
  attachments: [image, pdf],
  embeds: [],
  components: [],
  mention_roles: [],
  mentions: [],
  flags: 0,
  type: 0,
  timestamp: '2026-11-11T10:00:00.000Z',
  edited_timestamp: null,
 },
};

const labels = {
 forwardedFromLabel: 'Forwarded from somewhere',
 forwardUnavailableLabel: 'source unavailable',
 attachmentLabel: 'File',
};

const render = (msg: RMessage) => {
 const container = new ContainerBuilder();
 cloneMessageIntoContainer.call(container, msg, labels);
 return container.toJSON().components as APIMessageTopLevelComponent[];
};

const texts = (components: APIMessageTopLevelComponent[]) =>
 components.flatMap((c) => (c.type === ComponentType.TextDisplay ? [c.content] : []));

test('quotes the forwarded text', () => {
 assert.ok(texts(render(forward([snapshot]))).includes('> line one\n> line two'));
});

test('shows forwarded images in a gallery', () => {
 const gallery = render(forward([snapshot])).find((c) => c.type === ComponentType.MediaGallery);
 assert.deepEqual(
  gallery?.type === ComponentType.MediaGallery ? gallery.items.map((i) => i.media.url) : [],
  [image.url],
 );
});

test('links forwarded files that are not images', () => {
 assert.ok(texts(render(forward([snapshot]))).includes(`-# File: [notes.pdf](${pdf.url})`));
});

test('says the message was forwarded', () => {
 const shown = texts(render(forward([snapshot])));
 assert.ok(shown.includes('-# Forwarded from somewhere'));
 assert.ok(!shown.includes('-# source unavailable'));
});

test('flags a forward whose snapshot is missing', () => {
 assert.ok(texts(render(forward(null))).includes('-# source unavailable'));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { RMessage } from '@ayako/utility';
import { MessageReferenceType } from 'discord-api-types/v10';

import type Client from '../../../Classes/Client.js';

import forwardSourceLabel from './forwardSource.js';

const labels = {
 forwardedFromSource: ({ source }: { source: string }) => `Forwarded from ${source}`,
 forwardedSourceChannel: ({ channel, server }: { channel: string; server: string }) =>
  `#${channel} in ${server}`,
 forwardedSourceDm: () => 'a DM',
 forwardedSourceServer: () => 'another server',
};

const client = (names: { guild?: string; channel?: string; thread?: string }) =>
 ({
  cache: {
   guilds: { get: async () => (names.guild ? { name: names.guild } : null) },
   channels: { get: async () => (names.channel ? { name: names.channel } : null) },
   threads: { get: async () => (names.thread ? { name: names.thread } : null) },
  },
 }) as unknown as Client;

const msg = (ref: unknown) => ({ message_reference: ref }) as unknown as RMessage;

const guildRef = {
 type: MessageReferenceType.Forward,
 guild_id: '1',
 channel_id: '2',
 message_id: '3',
};

const link = 'https://discord.com/channels/1/2/3';

const label = (names: Parameters<typeof client>[0], ref: unknown = guildRef) =>
 forwardSourceLabel.call(client(names), msg(ref), labels);

test('names the channel and server with a jump link', async () => {
 assert.equal(
  await label({ guild: 'Ayako', channel: 'general' }),
  `Forwarded from [#general in Ayako](${link})`,
 );
});

test('falls back to the thread name', async () => {
 assert.equal(
  await label({ guild: 'Ayako', thread: 'help me' }),
  `Forwarded from [#help me in Ayako](${link})`,
 );
});

test('shows only the server when the channel is unknown', async () => {
 assert.equal(await label({ guild: 'Ayako' }), `Forwarded from [Ayako](${link})`);
});

test('uses generic text when nothing is cached', async () => {
 assert.equal(await label({}), `Forwarded from [another server](${link})`);
});

test('labels forwards out of a DM', async () => {
 assert.equal(
  await label({}, { type: MessageReferenceType.Forward, channel_id: '2', message_id: '3' }),
  'Forwarded from [a DM](https://discord.com/channels/@me/2/3)',
 );
});

test('escapes brackets in names', async () => {
 assert.equal(
  await label({ guild: 'A [b]', channel: 'general' }),
  `Forwarded from [#general in A \\[b\\]](${link})`,
 );
});

test('ignores messages that are not forwards', async () => {
 assert.equal(
  await label({ guild: 'Ayako' }, { ...guildRef, type: MessageReferenceType.Default }),
  null,
 );
 assert.equal(await label({ guild: 'Ayako' }, null), null);
});

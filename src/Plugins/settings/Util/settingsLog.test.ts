import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RequestHandlerError } from '@ayako/api';

import { postSettingsLog, SettingsLogAction, type SettingsLogEntry } from './settingsLog.js';

const G = '1';
const LOG = '30';

const entry: SettingsLogEntry = {
 action: SettingsLogAction.DesignSent,
 userId: '7',
 setting: 'embed-builder',
 channelId: '10',
 messageId: '500',
};

const spoken = new Proxy(
 {},
 {
  get: (_target, key) => (vars: Record<string, string>) =>
   [String(key), ...Object.values(vars)].join(' '),
 },
);

const makeFake = (
 opts: {
  row?: { guild: string; channel: string | null } | null;
  failRead?: boolean;
  createMessage?: () => Promise<unknown>;
 } = {},
) => {
 const calls: unknown[][] = [];
 const errors: unknown[][] = [];
 const api = {
  channels: {
   createMessage: async (...args: unknown[]) => {
    calls.push(args.slice(0, -1));
    return opts.createMessage ? opts.createMessage() : { id: 'm9' };
   },
  },
 };
 const fake = {
  client: {
   db: {
    client: {
     settingsLogSetting: {
      findFirst: async () => {
       if (opts.failRead) throw new Error('db down');
       return opts.row === undefined ? { guild: G, channel: LOG } : opts.row;
      },
     },
    },
   },
  },
  getAPI: async () => api,
  t: async () => ({ log: spoken }),
  resolveSchema: () => ({ plugin: { name: 'Embed Builder' }, schema: {} }),
  nonFatalError: (...args: unknown[]) => {
   errors.push(args);
  },
 } as never;

 return { fake, calls, errors };
};

test('no settings log row or no channel makes no API call', async () => {
 for (const row of [null, { guild: G, channel: null }]) {
  const { fake, calls, errors } = makeFake({ row });
  await postSettingsLog.call(fake, G, entry);
  assert.equal(calls.length, 0);
  assert.equal(errors.length, 0);
 }
});

test('a configured channel gets one message naming who, what, where and the link', async () => {
 const { fake, calls, errors } = makeFake();
 await postSettingsLog.call(fake, G, entry);

 assert.equal(calls.length, 1);
 const [channelId, body] = calls[0] as [string, { content: string; allowed_mentions: unknown }];
 assert.equal(channelId, LOG);
 assert.deepEqual(body.allowed_mentions, { parse: [] });
 assert.ok(body.content.startsWith(SettingsLogAction.DesignSent));
 for (const part of ['<@7>', '<#10>', 'Embed Builder', 'https://discord.com/channels/1/10/500']) {
  assert.ok(body.content.includes(part), part);
 }
 assert.equal(errors.length, 0);
});

test('an edit is recorded with the edited wording', async () => {
 const { fake, calls } = makeFake();
 await postSettingsLog.call(fake, G, { ...entry, action: SettingsLogAction.DesignEdited });
 const [, body] = calls[0] as [string, { content: string }];
 assert.ok(body.content.startsWith(SettingsLogAction.DesignEdited));
});

test('a refused or failed post resolves and reports a non-fatal error', async () => {
 const failures = [
  async () => new RequestHandlerError({ guildId: G }, 'refused'),
  async () => {
   throw new Error('network');
  },
 ];
 for (const createMessage of failures) {
  const { fake, calls, errors } = makeFake({ createMessage });
  await assert.doesNotReject(postSettingsLog.call(fake, G, entry));
  assert.equal(calls.length, 1);
  assert.equal(errors.length, 1);
 }
});

test('a failed settings read resolves and reports a non-fatal error', async () => {
 const { fake, calls, errors } = makeFake({ failRead: true });
 await assert.doesNotReject(postSettingsLog.call(fake, G, entry));
 assert.equal(calls.length, 0);
 assert.equal(errors.length, 1);
});

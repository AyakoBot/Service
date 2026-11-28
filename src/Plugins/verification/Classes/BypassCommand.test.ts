import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { RequestHandlerError } from '@ayako/api';

import type VerificationPlugin from '../Plugin.js';

import BypassCommand, { CheckOutcome } from './BypassCommand.js';
import { VerificationCommand } from './Routes.js';

interface Row {
 guild: string;
 active: boolean;
 botToken: string | null;
}

interface StubOptions {
 rows?: Row[];
 present?: string[];
 serving?: Record<string, string>;
 cached?: Record<string, string[]>;
 remote?: Record<string, string[]>;
 failing?: string[];
}

const main = 'MAIN';
const fleet = 'VBOT';

const stub = ({
 rows = [],
 present = [],
 serving = {},
 cached = {},
 remote = {},
 failing = [],
}: StubOptions = {}) => {
 const created: string[] = [];
 const deleted: string[] = [];
 const cacheSets: string[] = [];
 const order: string[] = [];
 const faults: string[] = [];
 const logs: string[] = [];

 const command = (botId: string, guildId: string, name: string) => ({
  id: `${botId}:${guildId}:${name}`,
  application_id: botId,
  name,
 });

 const apiFor = (botId: string) => ({
  botId,
  applicationCommands: {
   createGuildCommand: async (guildId: string, body: { name: string }) => {
    order.push(guildId);
    if (failing.includes(guildId)) return new RequestHandlerError({ guildId }, 'Missing Access');
    created.push(`${botId}@${guildId}`);
    return command(botId, guildId, body.name);
   },
   getGuildCommands: async (guildId: string) =>
    (remote[`${botId}@${guildId}`] ?? []).map((name) => command(botId, guildId, name)),
   deleteGuildCommand: async (guildId: string, id: string) => {
    deleted.push(`${botId}@${guildId}`);
    return id;
   },
  },
 });

 const plugin = {
  name: 'Verification',
  logger: { log: (line: string) => logs.push(line) },
  nonFatalError: (error: { errorMessage?: string }) => faults.push(error.errorMessage ?? 'error'),
  getAPI: async (guildId: string, token?: string | null) =>
   apiFor(token ? `custom-${token}` : (serving[guildId] ?? main)),
  getPluginAPI: () => apiFor(fleet),
  client: {
   getBaseAPI: () => apiFor(main),
   cache: {
    guilds: { get: async (guildId: string) => (present.includes(guildId) ? { id: guildId } : null) },
    guildCommands: {
     getAll: async (guildId: string, appId: string) =>
      (cached[`${appId}@${guildId}`] ?? []).map((name) => command(appId, guildId, name)),
     set: async (entry: { application_id: string; guild_id: string }) => {
      cacheSets.push(`${entry.application_id}@${entry.guild_id}`);
      return true;
     },
     del: async () => 1,
    },
   },
   db: {
    client: {
     verificationSetting: {
      findFirst: async ({ where }: { where: { guild: string } }) =>
       rows.find((row) => row.guild === where.guild) ?? null,
      findMany: async () => rows.filter((row) => row.active),
     },
    },
   },
  },
 } as unknown as VerificationPlugin;

 return { bypass: new BypassCommand(plugin), created, deleted, cacheSets, order, faults, logs };
};

describe('BypassCommand body', () => {
 it('is a guild-only /bypass with a required user option and Manage Server by default', () => {
  const { bypass } = stub();
  const body = bypass.body();

  assert.equal(body.name, VerificationCommand.Bypass);
  assert.equal(body.default_member_permissions, '32');
  assert.deepEqual(
   body.options?.map((option) => [option.name, option.required]),
   [['user', true]],
  );
 });
});

describe('BypassCommand.guildCommands', () => {
 it('returns /bypass only for an active guild and the bot that serves it', async () => {
  const { bypass } = stub({
   rows: [
    { guild: 'G', active: true, botToken: 'T' },
    { guild: 'H', active: false, botToken: 'T' },
   ],
  });

  assert.deepEqual(
   (await bypass.guildCommands('G', 'custom-T')).map((body) => body.name),
   [VerificationCommand.Bypass],
  );
  assert.deepEqual(await bypass.guildCommands('G', main), []);
  assert.deepEqual(await bypass.guildCommands('H', 'custom-T'), []);
  assert.deepEqual(await bypass.guildCommands('X', main), []);
 });
});

describe('BypassCommand.sync', () => {
 it('installs on the serving bot and removes cached copies from the other apps', async () => {
  const { bypass, created, deleted, cacheSets } = stub({
   rows: [{ guild: 'G', active: true, botToken: null }],
   serving: { G: fleet },
   cached: { [`${main}@G`]: [VerificationCommand.Bypass] },
  });

  await bypass.sync('G');

  assert.deepEqual(created, [`${fleet}@G`]);
  assert.deepEqual(cacheSets, [`${fleet}@G`]);
  assert.deepEqual(deleted, [`${main}@G`]);
 });

 it('removes the command from the serving bot once verification is off, fetching when uncached', async () => {
  const { bypass, created, deleted } = stub({
   rows: [{ guild: 'G', active: false, botToken: null }],
   remote: { [`${main}@G`]: ['ping', VerificationCommand.Bypass] },
  });

  await bypass.sync('G');

  assert.deepEqual(created, []);
  assert.deepEqual(deleted, [`${main}@G`]);
 });

 it('leaves an existing /bypass alone on a settings edit', async () => {
  const { bypass, created, deleted } = stub({
   rows: [{ guild: 'G', active: true, botToken: null }],
   cached: { [`${main}@G`]: [VerificationCommand.Bypass] },
  });

  await bypass.sync('G');

  assert.deepEqual(created, []);
  assert.deepEqual(deleted, []);
 });

 it('reports a failed install', async () => {
  const { bypass, faults } = stub({
   rows: [{ guild: 'G', active: true, botToken: null }],
   failing: ['G'],
  });

  await bypass.sync('G');

  assert.deepEqual(faults, ['Missing Access']);
 });
});

describe('BypassCommand.reconcile', () => {
 it('removes a stale copy from another app of ours at boot', async () => {
  const { bypass, created, deleted } = stub({
   rows: [{ guild: 'F', active: true, botToken: null }],
   present: ['F'],
   serving: { F: fleet },
   cached: {
    [`${main}@F`]: [VerificationCommand.Bypass],
    [`${fleet}@F`]: [VerificationCommand.Bypass],
   },
  });

  const tally = await bypass.reconcile();

  assert.deepEqual(created, []);
  assert.deepEqual(deleted, [`${main}@F`]);
  assert.equal(tally[CheckOutcome.Present], 1);
 });

 it('installs one guild at a time where missing and skips left, custom-bot and present guilds', async () => {
  const { bypass, created, order, logs } = stub({
   rows: [
    { guild: 'A', active: true, botToken: null },
    { guild: 'B', active: true, botToken: null },
    { guild: 'C', active: true, botToken: 'T' },
    { guild: 'D', active: true, botToken: null },
    { guild: 'E', active: true, botToken: null },
   ],
   present: ['A', 'C', 'D', 'E'],
   cached: { [`${main}@D`]: [VerificationCommand.Bypass] },
   failing: ['E'],
  });

  const tally = await bypass.reconcile();

  assert.deepEqual(created, [`${main}@A`]);
  assert.deepEqual(order, ['A', 'E']);
  assert.deepEqual(tally, {
   [CheckOutcome.Installed]: 1,
   [CheckOutcome.Present]: 1,
   [CheckOutcome.Skipped]: 2,
   [CheckOutcome.Failed]: 1,
  });
  assert.equal(logs.length, 1);
  assert.match(logs[0]!, /Missing Access: 1/);
 });
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import CommandInstaller from '../Classes/CommandInstaller.js';
import type RPPlugin from '../Plugin.js';

import { storedCipher } from './botOverride.js';

test('the stored override cipher is read from the guild row', async () => {
 const wheres: unknown[] = [];
 const plugin = {
  client: {
   db: {
    client: {
     rPSetting: {
      findFirst: async (args: { where: unknown }) => {
       wheres.push(args.where);
       return { botToken: 'cipher-1' };
      },
     },
    },
   },
  },
 };

 assert.equal(await storedCipher.call(plugin as unknown as RPPlugin, 'g1'), 'cipher-1');
 assert.deepEqual(wheres, [{ guild: 'g1' }]);
 assert.equal(await storedCipher.call(plugin as unknown as RPPlugin, ''), null);
});

test('installing with an explicit cipher resolves the API through that cipher', async () => {
 const resolved: unknown[][] = [];
 const plugin = {
  getAPI: async (...args: unknown[]) => {
   resolved.push(args);
   return {
    applicationCommands: {
     getGuildCommands: async () => [],
     bulkOverwriteGuildCommands: async () => [],
    },
   };
  },
  client: {
   db: { client: { rPSetting: { findFirst: async () => null, updateMany: async () => undefined } } },
  },
  nonFatalError: () => undefined,
 };
 const installer = new CommandInstaller(plugin as unknown as RPPlugin);

 await installer.install('g1', 'cipher-2');
 await installer.uninstall('g1', 'cipher-3');

 assert.deepEqual(resolved, [
  ['g1', 'cipher-2'],
  ['g1', 'cipher-3'],
 ]);
});

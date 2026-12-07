import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AuditLogEvent, type APIUser } from 'discord-api-types/v10';

import ScheduleFake from '../../../Util/scheduleFake.js';
import type WelcomePlugin from '../Plugin.js';

import { goodbyeExpired, involuntaryActions, queueGoodbye, reconcileGoodbyes } from './leave.js';

test('involuntary actions cover kick, prune and ban but not voluntary leaves', () => {
 assert.equal(involuntaryActions.includes(AuditLogEvent.MemberKick), true);
 assert.equal(involuntaryActions.includes(AuditLogEvent.MemberPrune), true);
 assert.equal(involuntaryActions.includes(AuditLogEvent.MemberBanAdd), true);

 assert.equal(involuntaryActions.includes(AuditLogEvent.MemberBanRemove), false);
 assert.equal(involuntaryActions.includes(AuditLogEvent.MemberRoleUpdate), false);
});

const goodbyeSetup = (marked: boolean) => {
 const db = new ScheduleFake();
 const markers = new Map<string, string>(marked ? [['welcome:involuntary:g1:u1', '1']] : []);
 let reads = 0;
 const plugin = {
  isEnabled: () => true,
  client: {
   cache: {
    scheduleDb: db,
    cacheDb: {
     get: async (key: string) => markers.get(key) ?? null,
     del: async (key: string) => Number(markers.delete(key)),
    },
    bans: { get: async () => null },
   },
   db: {
    client: {
     welcomeSetting: {
      findUnique: async () => {
       reads += 1;
       return null;
      },
     },
    },
   },
  },
 } as unknown as WelcomePlugin;
 return { db, plugin, reads: () => reads };
};

const leaver = { id: 'u1' } as APIUser;

test('a voluntary leave sends the goodbye once its settle key expires', async () => {
 const { db, plugin, reads } = goodbyeSetup(false);

 await queueGoodbye.call(plugin, 'g1', leaver);
 assert.equal(db.ttls.get('scheduled:welcome:goodbye:g1:u1'), 3);
 assert.equal(reads(), 0);

 await db.lapse('welcome:goodbye:g1:u1');
 await goodbyeExpired.call(plugin, 'scheduled:welcome:goodbye:g1:u1');

 assert.equal(reads(), 1);
 assert.equal(db.values.size, 0);
});

test('a kick marked during the settle window suppresses the goodbye', async () => {
 const { db, plugin, reads } = goodbyeSetup(true);

 await queueGoodbye.call(plugin, 'g1', leaver);
 await db.lapse('welcome:goodbye:g1:u1');
 await goodbyeExpired.call(plugin, 'scheduled:welcome:goodbye:g1:u1');

 assert.equal(reads(), 0);
 assert.equal(db.values.size, 0);
});

test('reconcile sends goodbyes whose key lapsed while the service was down', async () => {
 const { db, plugin, reads } = goodbyeSetup(false);

 await queueGoodbye.call(plugin, 'g1', leaver);
 await db.lapse('welcome:goodbye:g1:u1');
 await reconcileGoodbyes.call(plugin);

 assert.equal(reads(), 1);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type RPPlugin from '../Plugin.js';

import answersInteraction from './answersInteraction.js';

const rpApp = '1567700519068237834';
const mainApp = '650691698409734151';
const tokenFor = (appId: string) => `${Buffer.from(appId).toString('base64')}.x.y`;

const plugin = (token: string | undefined) =>
 ({
  getPluginBotToken: () => token,
  isLiveFor: (guildId: string) => guildId === 'pilot',
 }) as unknown as RPPlugin;

test('answersInteraction takes RP app interactions in DMs and live guilds only', () => {
 const rp = plugin(tokenFor(rpApp));

 assert.equal(answersInteraction.call(rp, { application_id: rpApp }), true);
 assert.equal(answersInteraction.call(rp, { application_id: rpApp, guild_id: 'pilot' }), true);
 assert.equal(answersInteraction.call(rp, { application_id: rpApp, guild_id: 'other' }), false);
});

test('answersInteraction takes main bot interactions only in a live guild', () => {
 const rp = plugin(tokenFor(rpApp));

 assert.equal(answersInteraction.call(rp, { application_id: mainApp, guild_id: 'pilot' }), true);
 assert.equal(answersInteraction.call(rp, { application_id: mainApp, guild_id: 'other' }), false);
 assert.equal(answersInteraction.call(rp, { application_id: mainApp }), false);
});

test('answersInteraction falls back to the live gate when no RP token is set', () => {
 const rp = plugin(undefined);

 assert.equal(answersInteraction.call(rp, { application_id: mainApp, guild_id: 'other' }), false);
 assert.equal(answersInteraction.call(rp, { application_id: mainApp, guild_id: 'pilot' }), true);
 assert.equal(answersInteraction.call(rp, { application_id: mainApp }), false);
});

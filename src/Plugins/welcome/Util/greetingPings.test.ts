/* eslint-disable @typescript-eslint/naming-convention */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
 ButtonStyle,
 ComponentType,
 type APIMessageTopLevelComponent,
 type APIUser,
} from 'discord-api-types/v10';

import { withPings } from './greetingPings.js';
import type { GreetingConfig } from './welcomeConfig.js';

const user = { id: '42' } as APIUser;

const config = (over: Partial<GreetingConfig> = {}): GreetingConfig => ({
 active: true,
 channel: 'c1',
 design: { embed: null, components: 'design', embedId: null, componentsId: null },
 pingJoin: true,
 pingRoles: [],
 pingUsers: [],
 ...over,
});

const text = (content: string) => ({ type: ComponentType.TextDisplay, content });

const design = (content: string) =>
 [{ type: ComponentType.Container, components: [text(content)] }] as APIMessageTopLevelComponent[];

test('withPings puts the mentions above the design', () => {
 const out = withPings(design('Welcome!'), config({ pingRoles: ['7'] }), user);

 assert.deepEqual(out[0], text('<@42>\n<@&7>'));
 assert.equal(out[1]?.type, ComponentType.Container);
});

test('withPings leaves the joining user out when the design text already mentions them', () => {
 assert.deepEqual(withPings(design('Hi <@42>'), config(), user), design('Hi <@42>'));
 assert.deepEqual(
  withPings(design('Hi <@42>'), config({ pingRoles: ['7'] }), user)[0],
  text('<@&7>'),
 );
});

test('withPings still mentions the user when only a button label names them', () => {
 const labelled = [
  {
   type: ComponentType.ActionRow,
   components: [
    { type: ComponentType.Button, style: ButtonStyle.Secondary, custom_id: 'x', label: '<@42>' },
   ],
  },
 ] as APIMessageTopLevelComponent[];

 assert.deepEqual(withPings(labelled, config(), user)[0], text('<@42>'));
});

test('withPings leaves out roles and users the design text already mentions', () => {
 const pinging = config({ pingJoin: false, pingRoles: ['7', '8'], pingUsers: ['9', '10'] });

 assert.deepEqual(withPings(design('Hey <@&7> and <@9>'), pinging, user)[0], text('<@&8>\n<@10>'));
});

test('withPings adds nothing when the design already mentions everyone it would ping', () => {
 const pinging = config({ pingRoles: ['7'], pingUsers: ['9'] });

 assert.deepEqual(
  withPings(design('Hi <@42> <@&7> <@!9>'), pinging, user),
  design('Hi <@42> <@&7> <@!9>'),
 );
});

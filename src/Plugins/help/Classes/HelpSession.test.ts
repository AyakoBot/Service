import assert from 'node:assert/strict';
import { test } from 'node:test';

import HelpSession, { HelpView, blankSession, type SessionEntry } from './HelpSession.js';
import { HelpRoute, LegacyRoute, routeSpace } from './Routes.js';
import { HelpTopic } from './Topics.js';

test('no route collides with v2 or contains an underscore', () => {
 const v2Routes: string[] = Object.values(LegacyRoute);
 const routes = Object.values(HelpRoute);

 assert.deepEqual(v2Routes.sort(), ['help/list', 'help/select', 'help/viewCommand']);
 assert.ok(routes.every((route) => !v2Routes.includes(route)));
 assert.ok(routes.every((route) => !route.includes('_')));
 assert.ok(routes.every((route) => route.startsWith(routeSpace)));
});

test('sessions keep the new shape', () => {
 const sessions = new HelpSession();
 const first: SessionEntry = { ...blankSession, view: HelpView.Topic, topic: HelpTopic.Economy };
 const id = sessions.create(first);

 assert.deepEqual(sessions.get(id), first);

 const next: SessionEntry = {
  ...first,
  view: HelpView.Group,
  topicPage: 2,
  path: 'mod',
  group: 'mod ban',
  area: 'moderation',
  page: 3,
  notice: 'hint',
 };
 sessions.update(id, next);

 assert.deepEqual(sessions.get(id), next);
 assert.equal(sessions.get('missing'), undefined);
 assert.ok(Object.isFrozen(blankSession));
});

test('session ids carry a per-instance token', () => {
 const first = new HelpSession().create(blankSession);
 const second = new HelpSession().create(blankSession);

 assert.notEqual(first, second);
 [first, second].forEach((id) => {
  assert.match(id, /^[0-9a-z]+$/);
  assert.ok(id.length <= 12, id);
 });
});

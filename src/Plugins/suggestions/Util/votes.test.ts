import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toggleVote } from './votes.js';

test('toggleVote covers all six transition cases', () => {
 assert.deepEqual(toggleVote(['1'], [], '1', true), { upvoted: [], downvoted: [] });
 assert.deepEqual(toggleVote(['1'], [], '1', false), { upvoted: [], downvoted: ['1'] });
 assert.deepEqual(toggleVote([], ['1'], '1', false), { upvoted: [], downvoted: [] });
 assert.deepEqual(toggleVote([], ['1'], '1', true), { upvoted: ['1'], downvoted: [] });
 assert.deepEqual(toggleVote([], [], '1', true), { upvoted: ['1'], downvoted: [] });
 assert.deepEqual(toggleVote([], [], '1', false), { upvoted: [], downvoted: ['1'] });
});

test('toggleVote leaves other voters untouched', () => {
 assert.deepEqual(toggleVote(['2'], ['3'], '1', true), { upvoted: ['2', '1'], downvoted: ['3'] });
});

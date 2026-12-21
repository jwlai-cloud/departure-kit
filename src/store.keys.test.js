import test from 'node:test';
import assert from 'node:assert/strict';
import { keyPart } from './store.js';

const KVS_KEY = /^(?!\s+$)[a-zA-Z0-9:._\s\-#]+$/; // Forge's pattern, from the INVALID_KEY error

test('graph item IDs (ARIs with /) make valid storage keys', () => {
  const goal = 'graph:ari:cloud:townsquare:0a1b-2c:goal/5f3e9a10-aaaa-bbbb-cccc-0123456789ab';
  const team = 'team:ari:cloud:identity::team/7d1c0000-1111-2222-3333-444455556666';
  for (const id of [goal, team]) {
    assert.match(`mark:plan-1:${keyPart(id)}`, KVS_KEY);
    assert.match(`answer:plan-1:${keyPart(id)}`, KVS_KEY);
  }
  assert.notEqual(keyPart(goal), keyPart(goal.replace('/', '#2f'))); // '#' is escaped too: no collisions
});

test('Jira and page item IDs keep their old keys', () => {
  assert.equal(keyPart('jira:10001'), 'jira:10001');
  assert.equal(keyPart('page:4390913'), 'page:4390913');
  assert.equal(keyPart('run-1:call_2'), 'run-1:call_2');
});

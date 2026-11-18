import test from 'node:test';
import assert from 'node:assert/strict';
import { OVERLOAD_AT, isOverloaded, openCount, mustFit } from './workload.js';

test('25 open items fits, 26 is overloaded; unknown counts never fit', async () => {
  assert.equal(OVERLOAD_AT, 25);
  assert.equal(isOverloaded(25), false);
  assert.equal(isOverloaded(26), true);
  assert.doesNotThrow(() => mustFit(25, 'Ana'));
  assert.throws(() => mustFit(26, 'Ana'), /Ana has 26 open work items/);
  assert.throws(() => mustFit(null, 'Ana'), /Could not count Ana/);
  assert.equal(await openCount(async () => ({ count: 7 }), 'x'), 7);
  assert.equal(await openCount(async () => ({}), 'x'), null);
  assert.equal(await openCount(async () => { throw new Error('boom'); }, 'x'), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { planAccess } from './access.js';

const started = { managerId: 'mo' };
const fromRequest = { managerId: null, reporterId: 'rita', requestKey: 'HR-1' };

test('the manager and admins get in; nobody else does', () => {
  assert.equal(planAccess(started, 'mo', false), 'manager');
  assert.equal(planAccess(started, 'ann', true), 'admin');
  assert.equal(planAccess(started, 'eve', false), null);
});

test('a request-started plan: only the reporter may claim it, until it is claimed', () => {
  assert.equal(planAccess(fromRequest, 'rita', false), 'claim');
  assert.equal(planAccess(fromRequest, 'eve', false), null); // seeing the request is not enough
  assert.equal(planAccess(fromRequest, 'ann', true), 'admin');
  assert.equal(planAccess({ ...fromRequest, managerId: 'ann' }, 'rita', false), null); // claimed by someone else
});

test('no plan or no caller: no access', () => {
  assert.equal(planAccess(null, 'mo', true), null);
  assert.equal(planAccess(started, '', true), null);
});

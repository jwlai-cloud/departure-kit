import test from 'node:test';
import assert from 'node:assert/strict';
import { planAccess, mayDo, listedFor } from './access.js';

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

test('only the manager acts; a reporter or admin may only claim an unclaimed plan', () => {
  const role = (plan, who, admin) => planAccess(plan, who, admin);
  // reporter of an unclaimed plan: view and claim, but no sign-off, owner change or agent
  assert.equal(mayDo(role(fromRequest, 'rita', false), 'view', fromRequest), true);
  assert.equal(mayDo(role(fromRequest, 'rita', false), 'claim', fromRequest), true);
  assert.equal(mayDo(role(fromRequest, 'rita', false), 'act', fromRequest), false);
  // admin on someone else's plan: view only; no remap, no agent, no writes
  assert.equal(mayDo(role(started, 'ann', true), 'view', started), true);
  assert.equal(mayDo(role(started, 'ann', true), 'claim', started), false);
  assert.equal(mayDo(role(started, 'ann', true), 'act', started), false);
  // admin may claim an unclaimed one
  assert.equal(mayDo(role(fromRequest, 'ann', true), 'claim', fromRequest), true);
  assert.equal(mayDo(role(started, 'mo', false), 'act', started), true);
  assert.equal(mayDo(null, 'view', started), false);
});

test('the plan list shows only your plans, unclaimed ones you raised, or all for admins', () => {
  const entries = [{ id: 1, managerId: 'mo' }, { id: 2, managerId: null, reporterId: 'rita' }, { id: 3, managerId: 'ann' }];
  assert.deepEqual(entries.filter((e) => listedFor(e, 'rita', false)).map((e) => e.id), [2]);
  assert.deepEqual(entries.filter((e) => listedFor(e, 'mo', false)).map((e) => e.id), [1]);
  assert.equal(entries.filter((e) => listedFor(e, 'boss', true)).length, 3);
});

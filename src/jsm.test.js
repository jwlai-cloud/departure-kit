// The request's status follows the plan (#7, ADR 0008). Uses the agent-side Jira
// transitions: on the dev site the JSM customer transitions for HR-104 were empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startRequest, resolveRequest, followRequest } from './jsm.js';

const CAT = { 'To Do': 'new', 'In Progress': 'indeterminate', 'SME Support Required': 'indeterminate', Restarted: 'indeterminate', Done: 'done', 'Closed as duplicate': 'done' };

function client(transitions, { commentFails = false } = {}) {
  const calls = [];
  return {
    calls,
    requestJira: async (path, opts = {}) => {
      const url = decodeURIComponent(path.value ?? String(path));
      const body = opts.body ? JSON.parse(opts.body) : undefined;
      calls.push({ url, body });
      if (body && /comment$/.test(url) && commentFails) return { ok: false, status: 500, text: async () => 'boom' };
      if (body) return { ok: true, status: 201, text: async () => '{}' };
      return { ok: true, status: 200, text: async () => JSON.stringify({ transitions: transitions.map(([name, to], n) => ({ id: String(n + 1), name, to: { name: to, statusCategory: { key: CAT[to] } } })) }) };
    },
  };
}
const moves = (c) => c.calls.filter((x) => x.body && /transitions$/.test(x.url));
const comments = (c) => c.calls.filter((x) => x.body && /comment$/.test(x.url));

// The dev site's HR workflow (HR-104, 2026-11-18): the side step comes first.
const HR = [['SME Support Required', 'SME Support Required'], ['Start', 'In Progress']];

test('start picks In Progress, not an earlier in-progress side step or a look-alike', async () => {
  const c = client(HR);
  assert.equal(await startRequest(c, 'HR-1'), 'In Progress');
  assert.deepEqual(moves(c)[0].body, { transition: { id: '2' } });
  assert.equal(await startRequest(client([['Restart', 'Restarted'], ['SME', 'SME Support Required']]), 'HR-1'), null);
});

test('resolve picks the done category', async () => {
  const c = client([['Start', 'In Progress'], ['Mark it', 'Done']]);
  assert.equal(await resolveRequest(c, 'HR-1'), 'Done');
  assert.equal(moves(c)[0].body.transition.id, '2');
  assert.equal(await resolveRequest(client([['Escalate', 'SME Support Required']]), 'HR-1'), null);
});

function store(plan) {
  const s = { plan, writes: 0 };
  return { s, deps: { getPlan: async () => s.plan, setPlan: async (p) => { s.writes++; s.plan = p; } } };
}
const READY = { id: 'p1', requestKey: 'HR-1', status: 'ready', items: [{}, {}] };

test('after a map: one nameless comment, then In Progress; a second map does neither again', async () => {
  const { s, deps } = store({ ...READY });
  const c = client(HR);
  await followRequest(c, 'p1', deps);
  await followRequest(c, 'p1', deps);
  assert.equal(comments(c).length, 1);
  assert.match(comments(c)[0].body.body, /^Handover planning has started: 2 items/);
  assert.equal(moves(c).length, 1);
  assert.equal(s.plan.requestStatus, 'In Progress');
  assert.equal(s.plan.requestCommented, true);
});

test('a failed comment is retried on the next map, a failed move is not written as a status', async () => {
  const { s, deps } = store({ ...READY });
  await followRequest(client([], { commentFails: true }), 'p1', deps);
  assert.equal(s.plan.requestCommented, undefined);
  assert.equal(s.plan.requestStatus, undefined);
  const c = client(HR);
  await followRequest(c, 'p1', deps);
  assert.equal(comments(c).length, 1);
  assert.equal(s.plan.requestStatus, 'In Progress');
});

test('nothing happens on a signed-off, failed or request-less plan', async () => {
  for (const plan of [{ ...READY, signedOff: { at: 'x' } }, { ...READY, status: 'error' }, { ...READY, requestKey: undefined }]) {
    const c = client(HR);
    await followRequest(c, 'p1', store(plan).deps);
    assert.equal(c.calls.length, 0);
  }
});

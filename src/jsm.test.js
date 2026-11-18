// The request's status follows the plan (#7). Uses the agent-side Jira transitions: on the
// dev site the JSM customer transitions for HR-104 were empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startRequest, resolveRequest } from './jsm.js';

function client(transitions) {
  const calls = [];
  return {
    calls,
    requestJira: async (path, opts = {}) => {
      const url = decodeURIComponent(path.value ?? String(path));
      calls.push({ url, body: opts.body ? JSON.parse(opts.body) : undefined });
      if (opts.body) return { ok: true, status: 204, text: async () => '' };
      return { ok: true, status: 200, text: async () => JSON.stringify({ transitions: transitions.map(([name, to], n) => ({ id: String(n + 1), name, to: { name: to } })) }) };
    },
  };
}

// The dev site's HR workflow (HR-104, 2026-11-18).
const HR = [['SME Support Required', 'SME Support Required'], ['Start', 'In Progress']];

test('mapping moves the request to In Progress', async () => {
  const c = client(HR);
  assert.equal(await startRequest(c, 'HR-1'), 'In Progress');
  const post = c.calls.find((x) => x.body);
  assert.deepEqual(post.body, { transition: { id: '2' } });
  assert.match(post.url, /issue\/HR-1\/transitions$/);
});

test('sign-off resolves the request, matching the target status first', async () => {
  const c = client([['Start', 'In Progress'], ['Mark it', 'Done']]);
  assert.equal(await resolveRequest(c, 'HR-1'), 'Done');
  assert.equal(c.calls.find((x) => x.body).body.transition.id, '2');
});

test('no matching transition: nothing is moved', async () => {
  const c = client([['Escalate', 'Escalated']]);
  assert.equal(await startRequest(c, 'HR-1'), null);
  assert.equal(await resolveRequest(c, 'HR-1'), null);
  assert.ok(!c.calls.some((x) => x.body));
});

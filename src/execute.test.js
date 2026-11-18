// Page owner change from the plan page: as the app, only for a manager who may edit the page (ADR 0006).
import test from 'node:test';
import assert from 'node:assert/strict';
import { changePageOwnerFor } from './execute.js';

function app({ mayEdit, ownerAfter = 'sam', checkFails = false }) {
  const calls = [];
  const ok = (out) => ({ ok: true, status: 200, text: async () => JSON.stringify(out) });
  return {
    calls,
    requestConfluence: async (path, opts = {}) => {
      const url = decodeURIComponent(path.value ?? String(path));
      const method = opts.method ?? 'GET';
      calls.push({ method, url, body: opts.body ? JSON.parse(opts.body) : undefined });
      if (/permission\/check$/.test(url)) return checkFails ? { ok: false, status: 500, text: async () => 'boom' } : ok({ hasPermission: mayEdit });
      if (method === 'PUT') return ok({});
      if (/body-format=storage/.test(url)) return ok({ title: 'Runbook', version: { number: 3 }, body: { storage: { value: '<p>x</p>' } } });
      return ok({ ownerId: ownerAfter });
    },
  };
}

test('a manager who may edit the page gets the owner changed, checked for them, not anyone else', async () => {
  const a = app({ mayEdit: true });
  assert.equal(await changePageOwnerFor(a, '42', 'sam', 'boss'), true);
  const check = a.calls.find((c) => /permission\/check/.test(c.url));
  assert.deepEqual(check.body, { subject: { type: 'user', identifier: 'boss' }, operation: 'update' });
  assert.equal(a.calls.find((c) => c.method === 'PUT').body.ownerId, 'sam');
});

test('a manager who may not edit the page gets nothing written', async () => {
  const a = app({ mayEdit: false });
  await assert.rejects(changePageOwnerFor(a, '42', 'sam', 'boss'), /can't edit this page/);
  assert.equal(a.calls.filter((c) => c.method === 'PUT').length, 0);
});

test('a failed permission check writes nothing', async () => {
  const a = app({ checkFails: true });
  await assert.rejects(changePageOwnerFor(a, '42', 'sam', 'boss'), /Could not check/);
  assert.equal(a.calls.filter((c) => c.method === 'PUT').length, 0);
});

test('Confluence ignoring ownerId comes back as false, so the item becomes a checklist task', async () => {
  assert.equal(await changePageOwnerFor(app({ mayEdit: true, ownerAfter: 'ada' }), '42', 'sam', 'boss'), false);
});

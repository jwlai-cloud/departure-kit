// Page owner change from the plan page: as the app, only for a manager who may edit the page (ADR 0006).
import test from 'node:test';
import assert from 'node:assert/strict';
import { changePageOwnerFor } from './execute.js';

const ARGS = { pageId: '42', accountId: 'sam', managerId: 'boss', leaverId: 'ada' };

function app({ mayEdit, ownerAfter = 'sam', checkFails = false, ownerNow = 'ada', ownerMayRead = true }) {
  const calls = [];
  const ok = (out) => ({ ok: true, status: 200, text: async () => JSON.stringify(out) });
  return {
    calls,
    requestConfluence: async (path, opts = {}) => {
      const url = decodeURIComponent(path.value ?? String(path));
      const method = opts.method ?? 'GET';
      calls.push({ method, url, body: opts.body ? JSON.parse(opts.body) : undefined });
      if (/permission\/check$/.test(url)) {
        if (checkFails) return { ok: false, status: 500, text: async () => 'boom' };
        const body = JSON.parse(opts.body);
        return ok({ hasPermission: body.operation === 'update' ? mayEdit : ownerMayRead });
      }
      if (method === 'PUT') return ok({});
      if (/body-format=storage/.test(url)) return ok({ title: 'Runbook', version: { number: 3 }, body: { storage: { value: '<p>x</p>' } } });
      const reads = calls.filter((c) => c.method === 'GET' && /\/pages\/42$/.test(c.url)).length;
      return ok({ ownerId: reads === 1 ? ownerNow : ownerAfter });
    },
  };
}

test('a manager who may edit the page gets the owner changed, checked for them, not anyone else', async () => {
  const a = app({ mayEdit: true });
  assert.equal(await changePageOwnerFor(a, ARGS), true);
  const checks = a.calls.filter((c) => /permission\/check/.test(c.url)).map((c) => c.body);
  assert.deepEqual(checks, [{ subject: { type: 'user', identifier: 'boss' }, operation: 'update' }, { subject: { type: 'user', identifier: 'sam' }, operation: 'read' }]);
  assert.equal(a.calls.find((c) => c.method === 'PUT').body.ownerId, 'sam');
});

test('a manager who may not edit the page gets nothing written', async () => {
  const a = app({ mayEdit: false });
  await assert.rejects(changePageOwnerFor(a, ARGS), /can't edit this page/);
  assert.equal(a.calls.filter((c) => c.method === 'PUT').length, 0);
});

test('a failed permission check writes nothing', async () => {
  const a = app({ checkFails: true });
  await assert.rejects(changePageOwnerFor(a, ARGS), /Could not check/);
  assert.equal(a.calls.filter((c) => c.method === 'PUT').length, 0);
});

test('Confluence ignoring ownerId comes back as false, so the item becomes a checklist task', async () => {
  assert.equal(await changePageOwnerFor(app({ mayEdit: true, ownerAfter: 'ada' }), ARGS), false);
});

test('a page the leaver no longer owns is not touched', async () => {
  const a = app({ mayEdit: true, ownerNow: 'someone-else' });
  await assert.rejects(changePageOwnerFor(a, ARGS), /no longer owns/);
  assert.equal(a.calls.filter((c) => c.method === 'PUT').length, 0);
});

test('a new owner who cannot read the page is refused', async () => {
  const a = app({ mayEdit: true, ownerMayRead: false });
  await assert.rejects(changePageOwnerFor(a, ARGS), /can't read this page/);
  assert.equal(a.calls.filter((c) => c.method === 'PUT').length, 0);
});

// Page owner change from the plan page: as the app, only for a manager who may edit the page (ADR 0006).
import test from 'node:test';
import assert from 'node:assert/strict';
import { changePageOwnerFor, handoverSpace, restrictHandoverPage, upsertHandoverPage } from './execute.js';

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

// ---------- Fable S1: which space the handover page goes in ----------
function spaces({ homes = {}, mayEdit = [] }) {
  const calls = [];
  const ok = (out) => ({ ok: true, status: 200, text: async () => JSON.stringify(out) });
  return {
    calls,
    requestConfluence: async (path, opts = {}) => {
      const url = decodeURIComponent(path.value ?? String(path));
      const body = opts.body ? JSON.parse(opts.body) : undefined;
      calls.push({ url, body });
      const s = /\/spaces\/(\w+)$/.exec(url);
      if (s) return homes[s[1]] ? ok({ id: s[1], homepageId: homes[s[1]] }) : { ok: false, status: 404, text: async () => 'no space' };
      const c = /\/content\/(\w+)\/permission\/check$/.exec(url);
      if (c) return ok({ hasPermission: mayEdit.includes(`${c[1]}:${body.subject.identifier}`) && body.operation === 'update' });
      return { ok: false, status: 404, text: async () => 'no fake' };
    },
  };
}
const pages = (...ids) => ids.map((s, n) => ({ id: `page:${n}`, kind: 'page', pageId: String(n), spaceId: s }));
const planFor = (items, extra = {}) => ({ leaver: { accountId: 'ada', name: 'Ada' }, managerId: 'mo', items, ...extra });

test('the demo space only for the demo leaver', async () => {
  const app = spaces({});
  assert.equal(await handoverSpace(app, planFor([]), { demoSpaceId: 'D', demoLeaverId: 'ada' }), 'D');
  await assert.rejects(handoverSpace(app, planFor([]), { demoSpaceId: 'D', demoLeaverId: 'someone-else' }), /No Confluence space/);
});

test('otherwise the space with most of the leaver\'s pages where the manager may edit the home page', async () => {
  const app = spaces({ homes: { A: 'hA', B: 'hB' }, mayEdit: ['hB:mo'] });
  // A has more pages, but the manager can't edit there: B is chosen.
  assert.equal(await handoverSpace(app, planFor(pages('A', 'A', 'B'))), 'B');
  const both = spaces({ homes: { A: 'hA', B: 'hB' }, mayEdit: ['hA:mo', 'hB:mo'] });
  assert.equal(await handoverSpace(both, planFor(pages('A', 'B', 'B'))), 'B');
  // The check is for the plan's manager, never anyone else.
  assert.ok(both.calls.filter((c) => /permission\/check/.test(c.url)).every((c) => c.body.subject.identifier === 'mo'));
});

test('no space the manager may edit, no pages, no manager or a missing space: a clear error, never another team\'s space', async () => {
  await assert.rejects(handoverSpace(spaces({ homes: { A: 'hA' } }), planFor(pages('A'))), /ask a space admin/i);
  await assert.rejects(handoverSpace(spaces({}), planFor([])), /No Confluence space/);
  await assert.rejects(handoverSpace(spaces({ homes: { A: 'hA' }, mayEdit: ['hA:mo'] }), planFor(pages('A'), { managerId: undefined })), /No Confluence space/);
  await assert.rejects(handoverSpace(spaces({ homes: {} }), planFor(pages('Z'))), /No Confluence space/);
});

// ---------- Fable S1: the handover page is restricted to the manager, the leaver and the app ----------
function confl(routes) {
  const calls = [];
  return {
    calls,
    requestConfluence: async (path, opts = {}) => {
      const url = decodeURIComponent(path.value ?? String(path));
      const method = opts.method ?? (opts.body ? 'POST' : 'GET');
      const body = opts.body ? JSON.parse(opts.body) : undefined;
      calls.push({ url, method, body });
      const hit = routes.find(([m, re]) => m === method && re.test(url));
      if (!hit) return { ok: false, status: 404, text: async () => 'no fake' };
      const out = typeof hit[2] === 'function' ? hit[2](body) : hit[2];
      if (out instanceof Error) return { ok: false, status: 403, text: async () => out.message };
      return { ok: true, status: 200, text: async () => JSON.stringify(out) };
    },
  };
}
const ME = ['GET', /user\/current$/, { accountId: 'app-1' }];

test('restriction: read for the manager, the leaver and the app; edit for the manager and the app only', async () => {
  const app = confl([ME, ['PUT', /content\/77\/restriction$/, {}]]);
  assert.equal(await restrictHandoverPage(app, '77', { managerId: 'mo', leaverId: 'ada' }), true);
  const put = app.calls.find((c) => c.method === 'PUT').body;
  const ids = (op) => put.find((r) => r.operation === op).restrictions.user.map((u) => u.accountId).sort();
  assert.deepEqual(ids('read'), ['ada', 'app-1', 'mo']);
  assert.deepEqual(ids('update'), ['app-1', 'mo']);
});

test('a new handover page is restricted; if Confluence refuses, the page stays and says so', async () => {
  const plan = { id: 'aaaaaaaa-1', createdAt: '2026-12-09', leaver: { accountId: 'ada', name: 'Ada' }, managerId: 'mo', items: [] };
  const config = { demoSpaceId: 'D', demoLeaverId: 'ada' };
  const created = ['POST', /\/wiki\/api\/v2\/pages$/, { id: '77', _links: { base: 'https://s/wiki', webui: '/p/77' } }];
  const ok = await upsertHandoverPage(confl([created, ME, ['PUT', /restriction$/, {}]]), plan, '<p>x</p>', config);
  assert.equal(ok.restricted, true);
  const refused = await upsertHandoverPage(confl([created, ME, ['PUT', /restriction$/, new Error('no permission')]]), plan, '<p>x</p>', config);
  assert.equal(refused.pageId, '77');
  assert.equal(refused.restricted, false);
});

test('an existing page is updated in place and its restriction is left alone', async () => {
  const plan = { id: 'p', managerId: 'mo', handover: { pageId: '77', url: 'u' }, leaver: { accountId: 'ada' }, items: [] };
  const app = confl([['GET', /pages\/77$/, { title: 'T', version: { number: 3 } }], ['PUT', /pages\/77$/, {}]]);
  await upsertHandoverPage(app, plan, '<p>y</p>', {});
  assert.ok(!app.calls.some((c) => /restriction/.test(c.url)));
  assert.equal(app.calls.find((c) => c.method === 'PUT').body.version.number, 4);
});

test('review: no manager, no page; the app missing from Confluence means no restriction; an open page is restricted on the next update', async () => {
  const config = { demoSpaceId: 'D', demoLeaverId: 'ada' };
  const base = { id: 'aaaaaaaa-1', createdAt: '2026-12-09', leaver: { accountId: 'ada', name: 'Ada' }, items: [] };
  const created = ['POST', /\/wiki\/api\/v2\/pages$/, { id: '77', _links: { base: 'https://s/wiki', webui: '/p/77' } }];
  const noManager = confl([created, ME, ['PUT', /restriction$/, {}]]);
  await assert.rejects(upsertHandoverPage(noManager, base, '<p>x</p>', config), /no manager yet/);
  assert.equal(noManager.calls.length, 0);
  // The app's own account unknown: the restriction is not sent (it would lock the app out).
  const noMe = confl([created, ['GET', /user\/current$/, {}], ['PUT', /restriction$/, {}]]);
  const open = await upsertHandoverPage(noMe, { ...base, managerId: 'mo' }, '<p>x</p>', config);
  assert.equal(open.restricted, false);
  assert.ok(!noMe.calls.some((c) => c.method === 'PUT' && /restriction/.test(c.url)));
  // The next update retries and records success.
  const later = confl([['GET', /pages\/77$/, { title: 'T', version: { number: 1 } }], ['PUT', /pages\/77$/, {}], ME, ['PUT', /restriction$/, {}]]);
  const r = await upsertHandoverPage(later, { ...base, managerId: 'mo', handover: { pageId: '77', url: 'u', restricted: false } }, '<p>y</p>', config);
  assert.equal(r.restricted, true);
  // An already restricted page keeps its flag and is not touched again.
  const fine = confl([['GET', /pages\/77$/, { title: 'T', version: { number: 2 } }], ['PUT', /pages\/77$/, {}]]);
  assert.equal((await upsertHandoverPage(fine, { ...base, managerId: 'mo', handover: { pageId: '77', url: 'u', restricted: true } }, '<p>z</p>', config)).restricted, true);
});

test('review: a failed edit-rights check says so, not "ask for edit rights"', async () => {
  const broken = {
    requestConfluence: async (path) => {
      const url = decodeURIComponent(path.value ?? String(path));
      if (/\/spaces\/A$/.test(url)) return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'A', homepageId: 'hA' }) };
      return { ok: false, status: 500, text: async () => 'boom' };
    },
  };
  await assert.rejects(handoverSpace(broken, { leaver: { accountId: 'ada' }, managerId: 'mo', items: [{ kind: 'page', pageId: '1', spaceId: 'A' }] }), /Could not check your edit rights/);
});

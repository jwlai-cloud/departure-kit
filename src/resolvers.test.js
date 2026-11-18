// Resolver wiring (#38): who may do what, through the real resolver definitions in
// src/index.js. Forge modules are replaced (node --experimental-test-module-mocks):
// memory KVS, a fake Jira that answers per caller, a recording queue. No site, no model.
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { memoryKvs, memoryQueue } from '../vendor/agent/testing.js';

const kvs = memoryKvs();
const queue = memoryQueue();
const defs = {};
// Per test: who is calling, who is a Jira admin, and every product call made.
const env = { caller: null, admins: new Set(), calls: [] };

function fakeClient(who) {
  const handle = (product) => async (path, opts = {}) => {
    const url = String(path);
    env.calls.push({ who, product, method: opts.method ?? 'GET', url });
    let out = null;
    if (/mypermissions\?permissions=ADMINISTER/.test(url)) out = { permissions: { ADMINISTER: { havePermission: env.admins.has(env.caller) } } };
    else if (/\/rest\/api\/3\/myself/.test(url)) out = { accountId: env.caller, displayName: `Name of ${env.caller}` };
    else return { ok: false, status: 404, text: async () => `no fake for ${url}` };
    return { ok: true, status: 200, text: async () => JSON.stringify(out) };
  };
  return { requestJira: handle('jira'), requestConfluence: handle('confluence'), requestTeamworkGraph: async () => ({ ok: false, status: 404, text: async () => 'no graph' }) };
}

mock.module('@forge/kvs', { namedExports: { kvs, WhereConditions: { beginsWith: (v) => ({ condition: 'BEGINS_WITH', values: [v] }) } } });
mock.module('@forge/events', { namedExports: { Queue: class { constructor() {} push(j) { return queue.push(j); } } } });
mock.module('@forge/llm', { namedExports: { chat: async () => { throw new Error('no model in tests'); } } });
mock.module('@forge/api', {
  defaultExport: { asUser: () => fakeClient('user'), asApp: () => fakeClient('app') },
  namedExports: { route: (s, ...v) => s.reduce((a, p, i) => a + p + (i < v.length ? encodeURIComponent(String(v[i])) : ''), '') },
});
mock.module('@forge/resolver', {
  defaultExport: class {
    define(name, fn) { defs[name] = fn; }
    getDefinitions() { return defs; }
  },
});

await import('./index.js');

const call = (name, accountId, payload = {}) => {
  env.caller = accountId;
  return defs[name]({ payload, context: { accountId } });
};

const PLAN = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const plan = (extra = {}) => ({
  id: PLAN,
  leaver: { accountId: 'ada', name: 'Ada' },
  createdAt: '2026-11-18T00:00:00Z',
  status: 'ready',
  items: [{ id: 'jira:1', kind: 'jira', key: 'DKD-1', title: 'DKD-1', status: 'open', risk: { level: 'high', onlyYou: true, reasons: [] } }],
  ...extra,
});

beforeEach(async () => {
  kvs.map.clear();
  queue.jobs.length = 0;
  env.admins = new Set(['root']);
  env.calls = [];
  await kvs.set('config', { appPageUrl: 'https://site/jira/apps/x/y', siteUrl: 'https://site' });
});

const save = async (p) => {
  await kvs.set(`plan:${p.id}`, p);
  const list = (await kvs.get('plans')) ?? [];
  await kvs.set('plans', [{ id: p.id, leaverName: p.leaver.name, requestKey: p.requestKey ?? '', createdAt: p.createdAt, status: p.status, managerId: p.managerId ?? null, reporterId: p.reporterId ?? '' }, ...list]);
};

// Each resolver that reads or changes one plan, with the level it needs.
const ACT = ['setOwner', 'executeItem', 'writeHandover', 'signOff', 'startAgent', 'decide', 'cancelAgent'];
const VIEW = ['getPlan', 'agentView'];

test('act resolvers: only the manager; an admin is refused, the reporter of a claimed plan and a stranger have no access, and nothing is written', async () => {
  for (const who of ['root', 'rita', 'stranger']) {
    for (const name of ACT) {
      await save(plan({ managerId: 'mo', reporterId: 'rita', requestKey: 'HR-1' }));
      const before = JSON.stringify(await kvs.get(`plan:${PLAN}`));
      await assert.rejects(call(name, who, { planId: PLAN, itemId: 'jira:1', accountId: 'ana', callId: 'c1', action: 'approve', force: true }), who === 'root' ? /Only the plan's manager/ : /do not have access/, `${name} as ${who}`);
      assert.equal(JSON.stringify(await kvs.get(`plan:${PLAN}`)), before, `${name} as ${who} changed the plan`);
      assert.equal(queue.jobs.length, 0, `${name} as ${who} queued a job`);
    }
  }
});

test('view resolvers: manager, admin and reporter may view; a stranger may not', async () => {
  await save(plan({ managerId: 'mo', reporterId: 'rita', requestKey: 'HR-1' }));
  for (const name of VIEW) {
    for (const who of ['mo', 'root']) await assert.doesNotReject(call(name, who, { planId: PLAN }), `${name} as ${who}`);
    await assert.rejects(call(name, 'stranger', { planId: PLAN }), /do not have access/, `${name} as stranger`);
  }
  // The reporter only while the plan is unclaimed (role 'claim').
  await save(plan({ reporterId: 'rita', requestKey: 'HR-1', status: 'waiting' }));
  await assert.doesNotReject(call('getPlan', 'rita', { planId: PLAN }));
});

test('the manager passes the gate (signOff with force signs off)', async () => {
  await save(plan({ managerId: 'mo' }));
  const out = await call('signOff', 'mo', { planId: PLAN, force: true });
  assert.equal(out.signedOff.accountId, 'mo');
  assert.equal(out.signedOff.open, 1);
});

test('the reporter cannot sign off, claimed or not', async () => {
  await save(plan({ reporterId: 'rita', requestKey: 'HR-1', status: 'waiting' }));
  await assert.rejects(call('signOff', 'rita', { planId: PLAN, force: true }), /Only the plan's manager/);
  await save(plan({ managerId: 'mo', reporterId: 'rita', requestKey: 'HR-1' }));
  await assert.rejects(call('signOff', 'rita', { planId: PLAN, force: true }), /do not have access/); // claimed by someone else: no role left
});

test('claim: the first claimer wins the race, the loser is refused, the winner may retry', async () => {
  await save(plan({ reporterId: 'rita', requestKey: 'HR-1', status: 'waiting', items: [] }));
  const [a, b] = await Promise.allSettled([call('remap', 'rita', { planId: PLAN }), call('remap', 'root', { planId: PLAN })]);
  const won = [a, b].filter((r) => r.status === 'fulfilled');
  const lost = [a, b].filter((r) => r.status === 'rejected');
  assert.equal(won.length, 1);
  assert.equal(lost.length, 1);
  assert.match(lost[0].reason.message, /Someone else has just claimed|Only the plan's manager/);
  const winner = (await kvs.get(`plan:${PLAN}`)).managerId;
  assert.ok(['rita', 'root'].includes(winner));
  assert.equal(await kvs.get(`claim:${PLAN}`), winner);
  // A crash after the claim key but before the plan was saved: the claimer may retry, nobody else.
  await save(plan({ reporterId: 'rita', requestKey: 'HR-1', status: 'waiting', items: [] }));
  await kvs.set(`claim:${PLAN}`, 'rita');
  await assert.rejects(call('remap', 'root', { planId: PLAN }), /Someone else has just claimed/);
  await assert.doesNotReject(call('remap', 'rita', { planId: PLAN }));
  assert.equal((await kvs.get(`plan:${PLAN}`)).managerId, 'rita');
});

test('a stranger cannot claim an unclaimed plan; once claimed, remap is the manager\'s', async () => {
  await save(plan({ reporterId: 'rita', requestKey: 'HR-1', status: 'waiting', items: [] }));
  await assert.rejects(call('remap', 'stranger', { planId: PLAN }), /do not have access/);
  assert.equal(await kvs.get(`claim:${PLAN}`), undefined);
  await save(plan({ managerId: 'mo', reporterId: 'rita', requestKey: 'HR-1' }));
  await assert.rejects(call('remap', 'rita', { planId: PLAN }), /do not have access/);
  await assert.rejects(call('remap', 'root', { planId: PLAN }), /Only the plan's manager/);
});

test('getHome lists the plans each person manages or may claim; admins see all', async () => {
  const mk = (id, extra) => save({ ...plan(extra), id });
  await mk('11111111-1111-1111-1111-111111111111', { managerId: 'mo' });
  await mk('22222222-2222-2222-2222-222222222222', { managerId: 'other' });
  await mk('33333333-3333-3333-3333-333333333333', { reporterId: 'rita', requestKey: 'HR-1', status: 'waiting' });
  await mk('44444444-4444-4444-4444-444444444444', { managerId: 'other', reporterId: 'rita', requestKey: 'HR-2' });
  const ids = async (who) => (await call('getHome', who)).plans.map((p) => p.id[0]).sort().join('');
  assert.equal(await ids('mo'), '1');
  assert.equal(await ids('rita'), '3'); // claimed plan 4 is no longer hers to see in the list
  assert.equal(await ids('root'), '1234');
  assert.equal(await ids('stranger'), '');
});

test('canApprove: only the manager decides, and nobody after sign-off', async () => {
  const { agent } = await import('./agent/index.js');
  assert.equal(typeof agent.approve, 'function');
  // The option the app passes to createAgent, exercised through the plan it reads.
  const { canApproveFor } = await import('./agent/index.js');
  await save(plan({ managerId: 'mo' }));
  const run = { input: { planId: PLAN } };
  assert.equal(await canApproveFor({ run, accountId: 'mo' }), true);
  assert.equal(await canApproveFor({ run, accountId: 'root' }), false);
  assert.equal(await canApproveFor({ run, accountId: undefined }), false);
  await save(plan({ managerId: 'mo', signedOff: { accountId: 'mo' } }));
  assert.equal(await canApproveFor({ run, accountId: 'mo' }), false);
});

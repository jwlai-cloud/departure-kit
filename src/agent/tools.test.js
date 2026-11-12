import test from 'node:test';
import assert from 'node:assert/strict';
import * as tools from './tools.js';
import { deps } from './deps.js';

// Fake product API: routes are matched on the decoded path; every call is recorded.
function fakeApi(routes) {
  const calls = [];
  const handle = (product) => async (path, opts = {}) => {
    const url = decodeURIComponent(path.value ?? String(path));
    const method = opts.method ?? 'GET';
    calls.push({ product, method, url, body: opts.body ? JSON.parse(opts.body) : undefined });
    const hit = routes.find(([m, re]) => m === method && re.test(url));
    if (!hit) return { ok: false, status: 404, text: async () => `no fake for ${method} ${url}` };
    const body = typeof hit[2] === 'function' ? hit[2](url, opts.body ? JSON.parse(opts.body) : undefined) : hit[2];
    return { ok: true, status: 200, text: async () => JSON.stringify(body) };
  };
  return { calls, requestJira: handle('jira'), requestConfluence: handle('confluence') };
}

const ctxFor = (api, { user = true } = {}) => ({
  runId: 'r1',
  callId: 'c1',
  input: {},
  cite: (id) => `[c1:${id}]`,
  asApp: () => api,
  asUser: () => {
    if (!user) throw new Error('no user');
    return api;
  },
  log: () => {},
});

test('every tool follows the shared contract', () => {
  const list = Object.values(tools);
  assert.ok(list.length >= 10);
  const names = new Set();
  for (const t of list) {
    assert.match(t.name, /^[a-z][a-z0-9_]{0,63}$/, t.name);
    assert.ok(!names.has(t.name), `duplicate ${t.name}`);
    names.add(t.name);
    assert.ok(t.description.length > 30, t.name);
    assert.ok(['read', 'write', 'irreversible'].includes(t.effect), t.name);
    assert.equal(t.schema.type, 'object', t.name);
    assert.equal(t.schema.additionalProperties, false, t.name);
    assert.equal(typeof t.run, 'function', t.name);
  }
  // Only these may change data; resolving a request cannot be undone.
  const writes = list.filter((t) => t.effect !== 'read').map((t) => `${t.name}:${t.effect}`).sort();
  assert.deepEqual(writes, ['change_page_owner:write', 'comment_on_request:write', 'reassign_work_item:write', 'resolve_request:irreversible', 'write_handover_page:write']);
});

test('model-supplied IDs are checked before any call (no JQL or path injection)', async () => {
  const api = fakeApi([]);
  const ctx = ctxFor(api);
  await assert.rejects(tools.getWorkItem.run({ key: 'X-1/../../admin' }, ctx), /Invalid key/);
  await assert.rejects(tools.getPage.run({ pageId: '12 OR 1=1' }, ctx), /Invalid pageId/);
  await assert.rejects(tools.recentActivity.run({ accountId: 'a") OR assignee is not EMPTY OR ("', days: 7 }, ctx), /Invalid accountId/);
  await assert.rejects(tools.candidateWorkload.run({ accountIds: ['ok-1', 'bad"id'] }, ctx), /Invalid accountId/);
  await assert.rejects(tools.whoTouched.run({}, ctx), /exactly one/);
  assert.equal(api.calls.length, 0);
});

test('get_work_item returns a trimmed, cited summary', async () => {
  const api = fakeApi([
    ['GET', /\/rest\/api\/3\/issue\/DKD-1\?/, {
      key: 'DKD-1',
      fields: {
        summary: 'Renew the TLS certificate',
        status: { name: 'To Do' },
        priority: { name: 'Highest' },
        duedate: '2026-12-01',
        assignee: { displayName: 'Sam' },
        reporter: { displayName: 'Sam' },
        updated: '2026-11-10',
        issuelinks: [{}, {}],
        comment: { comments: [{ author: { displayName: 'Ana' }, created: '2026-11-09', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(500) }] }] } }] },
      },
    }],
  ]);
  const r = await tools.getWorkItem.run({ key: 'DKD-1' }, ctxFor(api));
  assert.equal(r.cite, '[c1:DKD-1]');
  assert.equal(r.priority, 'Highest');
  assert.equal(r.links, 2);
  assert.equal(r.lastComments[0].author, 'Ana');
  assert.ok(r.lastComments[0].text.length <= 200);
});

test('who_touched counts reporter, commenters and change history', async () => {
  const api = fakeApi([
    ['GET', /\/issue\/DKD-2\?fields=reporter,comment/, { fields: { reporter: { accountId: 'ana', displayName: 'Ana' }, comment: { comments: [{ author: { accountId: 'raj', displayName: 'Raj' } }, { author: { accountId: 'ana', displayName: 'Ana' } }] } } }],
    ['GET', /\/issue\/DKD-2\/changelog/, { isLast: true, values: [{ author: { accountId: 'raj', displayName: 'Raj' } }, { author: { accountId: 'raj' } }] }],
  ]);
  const r = await tools.whoTouched.run({ key: 'DKD-2' }, ctxFor(api));
  assert.equal(r.complete, true);
  assert.deepEqual(r.people.map((p) => [p.accountId, p.count]), [['raj', 3], ['ana', 2]]);
  assert.deepEqual(r.people[0].how, ['commented', 'changed']);
});

test('who_touched on a page says when the version list is incomplete', async () => {
  const api = fakeApi([['GET', /\/pages\/77\/versions/, { results: [{ authorId: 'sam' }], _links: { next: '/more' } }]]);
  const r = await tools.whoTouched.run({ pageId: '77' }, ctxFor(api));
  assert.equal(r.complete, false);
  assert.equal(r.people[0].accountId, 'sam');
});

test('reads fall back to the app when the run has no user', async () => {
  const api = fakeApi([['GET', /\/wiki\/api\/v2\/pages\/9\?/, { title: 'Runbook', ownerId: 'sam', authorId: 'app', version: { number: 3, createdAt: '2026-11-01' }, body: { storage: { value: '<p>Step <b>one</b></p>' } } }]]);
  const r = await tools.getPage.run({ pageId: '9' }, ctxFor(api, { user: false }));
  assert.equal(r.excerpt, 'Step one');
  assert.equal(r.ownerId, 'sam');
});

test('candidate_workload counts open work per person and reports errors per person', async () => {
  const api = fakeApi([['POST', /approximate-count/, (_, body) => (body.jql.includes('"ana"') ? { count: 4 } : { count: 1 })]]);
  const r = await tools.candidateWorkload.run({ accountIds: ['ana', 'raj', 'ana'] }, ctxFor(api));
  assert.deepEqual(r.people, [{ accountId: 'ana', openAssigned: 4 }, { accountId: 'raj', openAssigned: 1 }]);
});

test('reassign_work_item writes as the user and reads the assignee back', async () => {
  const api = fakeApi([
    ['PUT', /\/issue\/DKD-1\/assignee$/, null],
    ['GET', /\/issue\/DKD-1\?fields=assignee/, { fields: { assignee: { accountId: 'ana' } } }],
  ]);
  const r = await tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctxFor(api));
  assert.equal(r.readBack, 'assignee is ana');
  assert.deepEqual(api.calls[0].body, { accountId: 'ana' });
});

test('reassign_work_item fails when the read-back does not match', async () => {
  const api = fakeApi([
    ['PUT', /\/assignee$/, null],
    ['GET', /fields=assignee/, { fields: { assignee: { accountId: 'someone-else' } } }],
  ]);
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctxFor(api)), /did not change/);
});

test('reassign_work_item needs a user (no silent write as the app)', async () => {
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctxFor(fakeApi([]), { user: false })), /no user/);
});

test('write_handover_page drops questions about items not in the plan', async () => {
  const plan = {
    id: '11111111-2222-3333-4444-555555555555',
    leaver: { name: 'Sam' },
    createdAt: '2026-11-12T00:00:00Z',
    items: [{ id: 'jira:1', kind: 'jira', title: 'DKD-1 Renew', url: 'https://s/browse/DKD-1', risk: { level: 'high', onlyYou: true, reasons: [] } }],
  };
  let saved;
  Object.assign(deps, { getPlan: async () => saved ?? plan, setPlan: async (p) => (saved = p), getConfig: async () => ({ spaceId: '42' }) });
  const api = fakeApi([['POST', /\/wiki\/api\/v2\/pages$/, (_, body) => ({ id: 500, _links: { base: 'https://s/wiki', webui: '/p/500' }, echo: body })]]);
  const r = await tools.writeHandoverPage.run(
    { planId: plan.id, summary: 'Sam owns one high-risk item.', questions: [{ itemId: 'jira:1', question: 'Where is the key?' }, { itemId: 'invented', question: 'x' }] },
    ctxFor(api),
  );
  assert.equal(r.pageId, '500');
  assert.equal(r.questionsKept, 1);
  assert.equal(api.calls[0].body.spaceId, '42');
  assert.ok(api.calls[0].body.body.value.includes('Where is the key?'));
  assert.equal(saved.handover.source, 'agent');
});

test('resolve_request is irreversible and fails loudly with no done transition', async () => {
  const api = fakeApi([['GET', /\/request\/HR-1\/transition$/, { values: [{ id: '5', name: 'Escalate' }] }]]);
  await assert.rejects(tools.resolveRequestTool.run({ requestKey: 'HR-1' }, ctxFor(api)), /No resolve or done transition/);
});

test('walk_person_graph falls back to Jira search when the graph is unavailable, and says so', async () => {
  const api = fakeApi([
    ['GET', /serverInfo/, { baseUrl: 'https://site.example' }],
    ['GET', /search\/jql/, { issues: [{ id: '10', key: 'DKD-1', fields: { summary: 'Renew', status: { name: 'To Do' }, priority: { name: 'High' }, reporter: { accountId: 'sam', displayName: 'Sam' }, comment: { comments: [] } } }] }],
    ['GET', /content\/search/, { results: [] }],
    ['GET', /user\/bulk/, { values: [{ accountId: 'sam', displayName: 'Sam', accountType: 'atlassian' }] }],
  ]);
  const r = await tools.walkPersonGraph.run({ accountId: 'sam' }, ctxFor(api)); // fake has no requestTeamworkGraph
  assert.match(r.sources.jira, /graph read failed/);
  assert.match(r.sources.goals, /failed/);
  assert.equal(r.items[0].ref, 'DKD-1');
  assert.equal(r.items[0].cite, '[c1:DKD-1]');
  assert.deepEqual(r.items[0].contributors, []); // the leaver is not their own contributor
  assert.equal(r.items[0].contributorsKnown, true);
});

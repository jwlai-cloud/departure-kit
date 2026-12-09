import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as tools from './tools.js';
import { deps } from './deps.js';

// Fake product API. Routes match on the decoded path; every call is recorded with the
// identity it was made as, so tests can tell user calls from app calls.
function fakeApi(routes, who) {
  const calls = [];
  const handle = (product) => async (path, opts = {}) => {
    const url = decodeURIComponent(path.value ?? String(path));
    const method = opts.method ?? 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ who, product, method, url, body });
    const hit = routes.find(([m, re]) => m === method && re.test(url));
    if (!hit) return { ok: false, status: 404, text: async () => `no fake for ${method} ${url}` };
    const out = typeof hit[2] === 'function' ? hit[2](url, body) : hit[2];
    if (out instanceof Error) return { ok: false, status: 500, text: async () => out.message };
    return { ok: true, status: 200, text: async () => JSON.stringify(out) };
  };
  return { calls, requestJira: handle('jira'), requestConfluence: handle('confluence') };
}

// One route table, two identities. `log` holds every call in order.
// Default: the approver 'mo' may assign any work item. Tests can override by routing first.
const ASSIGNABLE = ['GET', /user\/permission\/search\?permissions=ASSIGN_ISSUES/, (url) => [{ accountId: new URL(`https://x${url}`).searchParams.get('accountId') === 'mo' ? 'mo' : 'other' }]];

// Default: everyone has 3 open work items (not overloaded). Tests can override by routing first.
const LIGHT = ['POST', /search\/approximate-count/, { count: 3 }];

function ctxFor(routes, { user = true, input = {}, callId = 'c1', approvedBy = 'mo' } = {}) {
  const userApi = fakeApi([...routes, ASSIGNABLE, LIGHT], 'user');
  const appApi = fakeApi([...routes, ASSIGNABLE, LIGHT], 'app');
  const ctx = {
    approvedBy,
    runId: 'r1',
    callId,
    idempotencyKey: `r1:${callId}`,
    input,
    cite: (id) => `[${callId}:${id}]`,
    asApp: () => appApi,
    asUser: () => {
      if (!user) throw new Error('no user');
      return userApi;
    },
    log: () => {},
  };
  return { ctx, calls: () => [...userApi.calls, ...appApi.calls] };
}

const PLAN_ID = '11111111-2222-3333-4444-555555555555';
function usePlan(extra = {}) {
  const store = {
    plan: {
      id: PLAN_ID,
      leaver: { accountId: 'sam', name: 'Sam' },
      managerId: 'mo',
      requestKey: 'HR-1',
      createdAt: '2026-11-12T00:00:00Z',
      items: [
        { id: 'jira:1', kind: 'jira', key: 'DKD-1', title: 'DKD-1 Renew', url: 'https://s/browse/DKD-1', risk: { level: 'high', onlyYou: true, reasons: [] } },
        { id: 'page:9', kind: 'page', pageId: '9', title: 'Runbook', url: '', risk: { level: 'high', onlyYou: true, reasons: [] } },
      ],
      ...extra,
    },
  };
  store.marks = {};
  store.writes = {};
  Object.assign(deps, {
    getPlan: async () => store.plan,
    setPlan: async (p) => (store.plan = p),
    getConfig: async () => ({ demoSpaceId: '42', demoLeaverId: 'sam' }), // Sam is the demo leaver
    setMark: async (planId, itemId, m) => (store.marks[itemId] = m),
    withMarks: async (p) => p,
    getWrite: async (k) => store.writes[k],
    setWrite: async (k, v) => (store.writes[k] = v),
    claimHandoverWrite: async () => (store.lockHeld ? null : 'tok'),
    releaseHandoverWrite: async () => {},
  });
  return store;
}
const original = { ...deps };
afterEach(() => Object.assign(deps, original));
const input = { planId: PLAN_ID };

test('every tool follows the shared contract', () => {
  const list = Object.values(tools);
  assert.equal(list.length, 13);
  const names = new Set();
  for (const t of list) {
    assert.match(t.name, /^[a-z][a-z0-9_]{0,63}$/, t.name);
    assert.ok(!names.has(t.name), `duplicate ${t.name}`);
    names.add(t.name);
    assert.ok(['read', 'write', 'irreversible'].includes(t.effect), t.name);
    assert.equal(t.schema.type, 'object', t.name);
    assert.equal(t.schema.additionalProperties, false, t.name);
    assert.equal(typeof t.run, 'function', t.name);
  }
  const writes = list.filter((t) => t.effect !== 'read').map((t) => `${t.name}:${t.effect}`).sort();
  assert.deepEqual(writes, [
    'change_page_owner:write',
    'comment_on_request:irreversible', // emails the requester
    'propose_checklist_task:write', // changes only the plan
    'reassign_work_item:write',
    'resolve_request:irreversible',
    'write_handover_page:write',
  ]);
});

test('model-supplied IDs are checked before any call (no JQL or path injection)', async () => {
  const { ctx, calls } = ctxFor([]);
  await assert.rejects(tools.getWorkItem.run({ key: 'X-1/../../admin' }, ctx), /Invalid key/);
  await assert.rejects(tools.getPage.run({ pageId: '12 OR 1=1' }, ctx), /Invalid pageId/);
  await assert.rejects(tools.recentActivity.run({ accountId: 'a") OR assignee is not EMPTY OR ("', days: 7 }, ctx), /Invalid accountId/);
  await assert.rejects(tools.candidateWorkload.run({ accountIds: ['ok-1', 'bad"id'] }, ctx), /Invalid accountId/);
  await assert.rejects(tools.whoTouched.run({}, ctx), /exactly one/);
  assert.equal(calls().length, 0);
});

test('reads refuse to run without a user (no silent read as the app)', async () => {
  const { ctx, calls } = ctxFor([['GET', /pages\/9/, { title: 'x' }]], { user: false });
  await assert.rejects(tools.getPage.run({ pageId: '9' }, ctx), /no user/);
  assert.equal(calls().length, 0);
});

test('get_work_item returns the newest comments, trimmed and cited', async () => {
  const { ctx, calls } = ctxFor([
    ['GET', /\/issue\/DKD-1\?fields=/, { key: 'DKD-1', fields: { summary: 'Renew', status: { name: 'To Do' }, priority: { name: 'Highest' }, issuelinks: [{}, {}] } }],
    ['GET', /\/issue\/DKD-1\/comment\?orderBy=-created&maxResults=5/, {
      comments: [
        { author: { displayName: 'Newest' }, created: '2026-11-10', body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(500) }] }] } },
        { author: { displayName: 'Older' }, created: '2026-11-01', body: 'plain' },
      ],
    }],
  ]);
  const r = await tools.getWorkItem.run({ key: 'DKD-1' }, ctx);
  assert.equal(r.cite, '[c1:DKD-1]');
  assert.equal(r.links, 2);
  assert.deepEqual(r.lastComments.map((c) => c.author), ['Newest', 'Older']);
  assert.ok(r.lastComments[0].text.length <= 200);
  assert.ok(calls().every((c) => c.who === 'user'));
});

test('who_touched counts reporter, commenters and change history; flags missing comments', async () => {
  const { ctx } = ctxFor([
    ['GET', /\/issue\/DKD-2\?fields=reporter,comment/, { fields: { reporter: { accountId: 'ana', displayName: 'Ana' }, comment: { total: 3, comments: [{ author: { accountId: 'raj', displayName: 'Raj' } }, { author: { accountId: 'ana', displayName: 'Ana' } }] } } }],
    ['GET', /\/issue\/DKD-2\/changelog\?maxResults/, { isLast: true, values: [{ author: { accountId: 'raj', displayName: 'Raj' } }, { author: { accountId: 'raj' } }] }],
  ]);
  const r = await tools.whoTouched.run({ key: 'DKD-2' }, ctx);
  assert.equal(r.complete, false); // 3 comments, 2 read
  assert.deepEqual(r.people.map((p) => [p.accountId, p.count]), [['raj', 3], ['ana', 2]]);
  assert.deepEqual(r.people[0].how, ['commented', 'changed']);
});

test('who_touched reads the newest changelog page on long histories', async () => {
  const { ctx, calls } = ctxFor([
    ['GET', /\/issue\/DKD-3\?fields=reporter,comment/, { fields: { comment: { total: 0, comments: [] } } }],
    ['GET', /changelog\?startAt=150/, { isLast: true, values: [{ author: { accountId: 'recent' } }] }],
    ['GET', /changelog\?maxResults/, { isLast: false, total: 250, values: [{ author: { accountId: 'old' } }] }],
  ]);
  const r = await tools.whoTouched.run({ key: 'DKD-3' }, ctx);
  assert.deepEqual(r.people.map((p) => p.accountId).sort(), ['old', 'recent']);
  assert.equal(r.complete, false);
  assert.ok(calls().some((c) => /startAt=150/.test(c.url)));
});

test('who_touched on a page says when the version list is incomplete', async () => {
  const { ctx } = ctxFor([['GET', /\/pages\/77\/versions/, { results: [{ authorId: 'sam' }], _links: { next: '/more' } }]]);
  const r = await tools.whoTouched.run({ pageId: '77' }, ctx);
  assert.equal(r.complete, false);
  assert.equal(r.people[0].accountId, 'sam');
});

test('candidate_workload is per person, approximate, and reports a failure per person', async () => {
  const { ctx } = ctxFor([['POST', /approximate-count/, (_, body) => (body.jql.includes('"raj"') ? new Error('boom') : { count: 4 })]]);
  const r = await tools.candidateWorkload.run({ accountIds: ['ana', 'raj', 'ana'] }, ctx);
  assert.deepEqual(r.people[0], { cite: '[c1:ana]', accountId: 'ana', openAssignedApprox: 4, overloaded: false });
  assert.deepEqual(r.fits, ['ana']); // raj's count failed: not counted as fitting
  assert.equal(r.people.length, 2);
  assert.match(r.people[1].error, /500/);
});

test('walk_person_graph falls back to Jira search when the graph is unavailable, and stays near 8 KB', async () => {
  const many = Array.from({ length: 60 }, (_, n) => ({
    id: String(n),
    key: `DKD-${n}`,
    fields: { summary: 'A long work item title '.repeat(6), status: { name: 'In Progress' }, priority: { name: 'High' }, reporter: { accountId: `p${n}`, displayName: 'Someone With A Long Name' }, comment: { total: 0, comments: [] } },
  }));
  const { ctx } = ctxFor([
    ['GET', /serverInfo/, { baseUrl: 'https://site.example' }],
    ['GET', /search\/jql/, { issues: many }],
    ['GET', /content\/search/, { results: [] }],
    ['GET', /\/rest\/api\/3\/user\?accountId=/, { displayName: 'Someone With A Long Name', accountType: 'atlassian', active: true }],
  ]);
  ctx.input = { viewerId: 'mo', leaverId: 'sam' };
  const r = await tools.walkPersonGraph.run({ accountId: 'sam' }, ctx); // fake has no requestTeamworkGraph
  assert.match(r.sources.jira, /graph read failed/);
  assert.equal(r.total, 60);
  assert.equal(r.items.length, 25);
  assert.equal(r.items[0].cite, '[c1:DKD-0]');
  assert.ok(JSON.stringify(r).length < 9000, `result is ${JSON.stringify(r).length} chars`);
});

test('writes refuse targets outside the plan, and any change after sign-off', async () => {
  usePlan();
  const { ctx, calls } = ctxFor([], { input });
  await assert.rejects(tools.reassignWorkItem.run({ key: 'OTHER-1', accountId: 'ana' }, ctx), /not in this handover plan/);
  await assert.rejects(tools.changePageOwnerTool.run({ pageId: '123', accountId: 'ana' }, ctx), /not in this handover plan/);
  usePlan({ signedOff: { name: 'Mo', at: '2026-11-12' } });
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx), /signed off/);
  await assert.rejects(tools.writeHandoverPage.run({ summary: 'Sam owns one high-risk item.' }, ctx), /signed off/);
  const noPlan = ctxFor([], { input: {} }).ctx;
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, noPlan), /Invalid run planId/);
  assert.equal(calls().length, 0);
});

test('reassign_work_item writes as the app (behind approval), reads back, and does not write twice on retry', async () => {
  const store = usePlan();
  const routes = [
    ['PUT', /\/issue\/DKD-1\/assignee$/, null],
    ['GET', /\/issue\/DKD-1\?fields=assignee/, { fields: { assignee: { accountId: 'ana' } } }],
  ];
  const { ctx, calls } = ctxFor(routes, { input });
  const r = await tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx);
  assert.equal(r.readBack, 'assignee is ana');
  const put = calls().find((c) => c.method === 'PUT');
  assert.equal(put.who, 'app');
  assert.deepEqual(put.body, { accountId: 'ana' });
  const again = await tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx);
  assert.equal(again.replayed, true);
  assert.equal(calls().filter((c) => c.method === 'PUT').length, 1);
  assert.ok(store.writes['r1:c1']);
});

test('reassign_work_item fails when the read-back does not match', async () => {
  usePlan();
  const { ctx } = ctxFor([
    ['PUT', /\/assignee$/, null],
    ['GET', /fields=assignee/, { fields: { assignee: { accountId: 'someone-else' } } }],
  ], { input });
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx), /did not change/);
});

test('comment_on_request goes only to this plan\'s request, as the app, and reads it back', async () => {
  usePlan();
  const { ctx, calls } = ctxFor([
    ['POST', /\/request\/HR-1\/comment$/, { id: 7 }],
    ['GET', /\/request\/HR-1\/comment\/7$/, { body: 'Handover 3 of 5 done' }],
  ], { input });
  const r = await tools.commentOnRequestTool.run({ body: 'Handover 3 of 5 done' }, ctx);
  assert.equal(r.requestKey, 'HR-1');
  assert.equal(r.readBack, 'Handover 3 of 5 done');
  assert.ok(calls().every((c) => c.who === 'app'));
  assert.equal(calls()[0].body.public, true);
});

test('write_handover_page drops questions about items not in the plan and saves the page ID', async () => {
  const store = usePlan();
  const { ctx, calls } = ctxFor([
    ['POST', /\/wiki\/api\/v2\/pages$/, { id: 500, _links: { base: 'https://s/wiki', webui: '/p/500' } }],
    ['GET', /\/wiki\/api\/v2\/pages\/500$/, { title: 'Handover: Sam', version: { number: 1 } }],
  ], { input });
  const r = await tools.writeHandoverPage.run({ summary: 'Sam owns two high-risk items.', questions: [{ itemId: 'jira:1', question: 'Where is the key?' }, { itemId: 'invented', question: 'x' }] }, ctx);
  assert.equal(r.pageId, '500');
  assert.equal(r.questionsKept, 1);
  const post = calls().find((c) => c.method === 'POST');
  assert.equal(post.body.spaceId, '42');
  assert.ok(post.body.body.value.includes('Where is the key?'));
  assert.equal(store.plan.handover.pageId, '500');
  assert.match(r.readBack, /version 1/);
});

test('write_handover_page updates the existing page with the next version', async () => {
  usePlan({ handover: { pageId: '500', url: 'https://s/wiki/p/500' } });
  const { ctx, calls } = ctxFor([
    ['GET', /\/wiki\/api\/v2\/pages\/500$/, { title: 'Handover: Sam', version: { number: 4 } }],
    ['PUT', /\/wiki\/api\/v2\/pages\/500$/, {}],
  ], { input, callId: 'c2' });
  await tools.writeHandoverPage.run({ summary: 'Sam owns two high-risk items.' }, ctx);
  const put = calls().find((c) => c.method === 'PUT');
  assert.equal(put.body.version.number, 5);
  assert.equal(put.body.title, 'Handover: Sam');
  assert.ok(!calls().some((c) => c.method === 'POST'));
});

test('resolve_request only after sign-off, then reads the status back', async () => {
  usePlan();
  const { ctx } = ctxFor([], { input });
  await assert.rejects(tools.resolveRequestTool.run({}, ctx), /not signed off/);

  usePlan({ signedOff: { name: 'Mo', at: '2026-11-12' } });
  const ok = ctxFor([
    ['GET', /\/issue\/HR-1\/transitions$/, { transitions: [{ id: '5', name: 'Escalate', to: { name: 'Escalated', statusCategory: { key: 'indeterminate' } } }, { id: '9', name: 'Resolve this issue', to: { name: 'Resolved', statusCategory: { key: 'done' } } }] }],
    ['POST', /\/issue\/HR-1\/transitions$/, null],
    ['GET', /\/request\/HR-1$/, { currentStatus: { status: 'Resolved' } }],
  ], { input });
  const r = await tools.resolveRequestTool.run({}, ok.ctx);
  assert.equal(ok.calls().find((c) => c.method === 'POST').body.transition.id, '9');
  assert.match(r.readBack, /status Resolved after "Resolved"/);

  const none = ctxFor([['GET', /\/issue\/HR-1\/transitions$/, { transitions: [{ id: '5', name: 'Escalate', to: { name: 'Escalated' } }] }]], { input, callId: 'c3' });
  await assert.rejects(tools.resolveRequestTool.run({}, none.ctx), /No resolve or done transition/);
});

test('writes never call as the user (ADR 0009): they work in a run with no user session', async () => {
  usePlan();
  const { ctx, calls } = ctxFor([
    ['PUT', /\/issue\/DKD-1\/assignee$/, null],
    ['GET', /\/issue\/DKD-1\?fields=assignee/, { fields: { assignee: { accountId: 'ana' } } }],
  ], { user: false, input, callId: 'c9' });
  await tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx);
  assert.ok(calls().length > 0 && calls().every((c) => c.who === 'app'));
});

test('an approved reassignment marks the plan item done (own key), with who approved and a name', async () => {
  const store = usePlan({ teammates: [{ accountId: 'ana', name: 'Ana Ruiz' }] });
  const { ctx } = ctxFor([
    ['PUT', /\/issue\/DKD-1\/assignee$/, null],
    ['GET', /\/issue\/DKD-1\?fields=assignee/, { fields: { assignee: { accountId: 'ana' } } }],
  ], { input, callId: 'c7' });
  ctx.approvedBy = 'mo';
  await tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx);
  const m = store.marks['jira:1'];
  assert.deepEqual([m.status, m.how, m.by, m.decision.name], ['done', 'agent', 'mo', 'Ana Ruiz']);
  assert.equal(store.plan.items.find((i) => i.key === 'DKD-1').status, undefined); // plan record untouched
  assert.equal(store.marks['page:9'], undefined);
});

test('a page owner change Confluence ignored leaves the item unmarked', async () => {
  const store = usePlan();
  const { ctx } = ctxFor([
    ['POST', /\/content\/9\/permission\/check$/, { hasPermission: true }],
    ['GET', /\/pages\/9\?body-format=storage/, { title: 'Runbook', version: { number: 2 }, body: { storage: { value: '<p>x</p>' } } }],
    ['PUT', /\/pages\/9$/, {}],
    ['GET', /\/pages\/9$/, { ownerId: 'sam' }],
  ], { input, callId: 'c8' });
  ctx.approvedBy = 'mo';
  const r = await tools.changePageOwnerTool.run({ pageId: '9', accountId: 'ana' }, ctx);
  assert.equal(r.changed, false);
  assert.equal(store.marks['page:9'], undefined);
});

test('change_page_owner refuses when the approver cannot edit the page (the write runs as the app)', async () => {
  usePlan();
  const { ctx, calls } = ctxFor([['GET', /\/pages\/9$/, { ownerId: 'sam' }], ['POST', /\/content\/9\/permission\/check$/, (_, body) => ({ hasPermission: body.subject.identifier !== 'eve' })]], { input, callId: 'c10' });
  ctx.approvedBy = 'eve';
  await assert.rejects(tools.changePageOwnerTool.run({ pageId: '9', accountId: 'ana' }, ctx), /has no edit rights on page 9/);
  assert.equal(calls().find((c) => c.method === 'POST' && /permission\/check/.test(c.url)).body.operation, 'update');
  assert.ok(!calls().some((c) => c.method === 'PUT'));
});

test('reassign_work_item refuses when the approver may not assign the item', async () => {
  usePlan();
  const { ctx, calls } = ctxFor([], { input, callId: 'c11', approvedBy: 'eve' });
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx), /may not assign DKD-1/);
  assert.ok(!calls().some((c) => c.method === 'PUT'));
});

test('crafted out-of-scope arguments are refused in code too (a second line behind the runtime schema check)', async () => {
  usePlan();
  const { ctx, calls } = ctxFor([], { input: { ...input, leaverId: 'ada' }, callId: 'c12' });
  await assert.rejects(tools.walkPersonGraph.run({ accountId: 'ceo' }, ctx), /only the leaver/);
  await assert.rejects(tools.reassignWorkItem.run({ key: 'HR-1', accountId: 'ana' }, ctx), /not in this handover plan/);
  await assert.rejects(tools.changePageOwnerTool.run({ pageId: '424242', accountId: 'ana' }, ctx), /not in this handover plan/);
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1"; DROP', accountId: 'ana' }, ctx), /Invalid key/);
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana" OR 1=1' }, ctx), /Invalid accountId/);
  assert.equal(calls().length, 0);
});

test('the agent cannot name the leaver in a public request comment', async () => {
  usePlan({ leaver: { name: 'Sam Lee' } });
  const { ctx, calls } = ctxFor([], { input, callId: 'c13' });
  await assert.rejects(tools.commentOnRequestTool.run({ body: 'Handover for sam is half done.' }, ctx), /must not name the leaver/);
  assert.equal(calls().length, 0);
});

test('walk_person_graph refuses a run with no leaver or no manager in its input', async () => {
  const { ctx } = ctxFor([], { input: { viewerId: 'mo' }, callId: 'c14' });
  await assert.rejects(tools.walkPersonGraph.run({ accountId: 'sam' }, ctx), /only the leaver/);
  const second = ctxFor([], { input: { leaverId: 'sam' }, callId: 'c15' });
  await assert.rejects(tools.walkPersonGraph.run({ accountId: 'sam' }, second.ctx), /no manager/);
});

test('rules cap how many items one person takes over (the model cannot exceed it)', async () => {
  const items = [1, 2, 3, 4].map((n) => ({ id: `jira:${n}`, kind: 'jira', key: `DKD-${n}`, title: `DKD-${n}`, risk: { level: 'high', onlyYou: true, reasons: [] } }));
  const held = items.slice(0, 3).map((i) => ({ ...i, status: 'done', decision: { accountId: 'ana', name: 'Ana' } }));
  usePlan({ items: [...held, items[3]] });
  deps.withMarks = async (p) => p;
  const { ctx, calls } = ctxFor([], { input, callId: 'c16' });
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-4', accountId: 'ana' }, ctx), /already takes over 3 items/);
  assert.ok(!calls().some((c) => c.method === 'PUT'));
  // someone else is fine
  const ok = ctxFor([
    ['PUT', /\/issue\/DKD-4\/assignee$/, null],
    ['GET', /\/issue\/DKD-4\?fields=assignee/, { fields: { assignee: { accountId: 'raj' } } }],
  ], { input, callId: 'c17' });
  await tools.reassignWorkItem.run({ key: 'DKD-4', accountId: 'raj' }, ok.ctx);
});

test('cap: boundary, self, agent marks and pages', async () => {
  const mk = (n, kind = 'jira') => (kind === 'jira'
    ? { id: `jira:${n}`, kind, key: `DKD-${n}`, title: `DKD-${n}`, risk: { level: 'high', onlyYou: true, reasons: [] } }
    : { id: `page:${n}`, kind, pageId: String(n), title: `P${n}`, risk: { level: 'high', onlyYou: true, reasons: [] } });
  const store = usePlan({ items: [mk(1), mk(2), mk(3), mk(4), mk(9, 'page')] });
  // Agent marks count: merge them the way store.withMarks does.
  deps.withMarks = async (p) => ({ ...p, items: p.items.map((i) => (store.marks[i.id] ? { ...i, ...store.marks[i.id] } : i)) });
  store.marks['jira:1'] = { status: 'done', decision: { accountId: 'ana' } };
  store.marks['jira:2'] = { status: 'done', decision: { accountId: 'ana' } };
  const assign = (key, callId) => ctxFor([
    ['PUT', new RegExp(`/issue/${key}/assignee$`), null],
    ['GET', new RegExp(`/issue/${key}\\?fields=assignee`), { fields: { assignee: { accountId: 'ana' } } }],
  ], { input, callId });
  // two held: a third is allowed, and is marked
  await tools.reassignWorkItem.run({ key: 'DKD-3', accountId: 'ana' }, assign('DKD-3', 'c20').ctx);
  assert.equal(store.marks['jira:3'].decision.accountId, 'ana');
  // re-running an item already counted is not refused by counting itself
  delete store.writes['r1:c20'];
  await tools.reassignWorkItem.run({ key: 'DKD-3', accountId: 'ana' }, assign('DKD-3', 'c20').ctx);
  // a fourth is refused, for work items and for pages
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-4', accountId: 'ana' }, assign('DKD-4', 'c21').ctx), /already takes over 3/);
  await assert.rejects(tools.changePageOwnerTool.run({ pageId: '9', accountId: 'ana' }, ctxFor([], { input, callId: 'c22' }).ctx), /already takes over 3/);
});

test('cap: a replayed write is never refused, even after the person reached the cap', async () => {
  const store = usePlan();
  store.writes['r1:c23'] = { key: 'DKD-1', readBack: 'assignee is ana' };
  deps.withMarks = async () => { throw new Error('cap must not be checked on a replay'); };
  const r = await tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctxFor([], { input, callId: 'c23' }).ctx);
  assert.equal(r.replayed, true);
});

test('walk results carry the plan item ID the handover page questions need', async () => {
  const { ctx } = ctxFor([
    ['GET', /serverInfo/, { baseUrl: 'https://s' }],
    ['GET', /search\/jql/, { issues: [{ id: '10', key: 'DKD-1', fields: { summary: 'x', comment: { total: 0, comments: [] } } }] }],
    ['GET', /content\/search/, { results: [] }],
  ], { input: { viewerId: 'mo', leaverId: 'sam' } });
  const r = await tools.walkPersonGraph.run({ accountId: 'sam' }, ctx);
  assert.equal(r.items[0].itemId, 'jira:10');
});

// ---------- #53: overloaded people take nothing over (a rule, not prompt wording) ----------
const COUNTS = { ana: 3, raj: 31, tia: 27 };
const COUNT = ['POST', /approximate-count/, (_, body) => ({ count: COUNTS[/"(\w+)"/.exec(body.jql)[1]] })];

test('candidate_workload marks overloaded people and says when nobody fits', async () => {
  const { ctx } = ctxFor([COUNT]);
  const some = await tools.candidateWorkload.run({ accountIds: ['ana', 'raj'] }, ctx);
  assert.deepEqual(some.fits, ['ana']);
  assert.equal(some.people.find((p) => p.accountId === 'raj').overloaded, true);
  assert.equal(some.verdict, undefined);
  const none = await tools.candidateWorkload.run({ accountIds: ['raj', 'tia'] }, ctx);
  assert.deepEqual(none.fits, []);
  assert.match(none.verdict, /no_owner.*propose_checklist_task/);
});

test('the change tools refuse an overloaded new owner, and write nothing (Sprint 2 live eval, scenario 3)', async () => {
  usePlan();
  const page = ctxFor([COUNT, ['GET', /\/pages\/9$/, { ownerId: 'sam' }], ['POST', /permission\/check$/, { hasPermission: true }]], { input, callId: 'c30' });
  await assert.rejects(tools.changePageOwnerTool.run({ pageId: '9', accountId: 'tia' }, page.ctx), /27 open work items \(more than 25 counts as overloaded\)/);
  assert.ok(!page.calls().some((c) => c.method === 'PUT'));
  const issue = ctxFor([COUNT], { input, callId: 'c31' });
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'raj' }, issue.ctx), /overloaded/);
  assert.ok(!issue.calls().some((c) => c.method === 'PUT'));
});

test('an unknown workload is refused too: the rule must be checkable', async () => {
  usePlan();
  const { ctx, calls } = ctxFor([['POST', /approximate-count/, new Error('boom')]], { input, callId: 'c32' });
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx), /Could not count/);
  assert.ok(!calls().some((c) => c.method === 'PUT'));
});

test('propose_checklist_task leaves the item to the manager with the reason, and touches no product', async () => {
  const store = usePlan();
  const { ctx, calls } = ctxFor([], { input, callId: 'c33' });
  await tools.proposeChecklistTask.run({ ref: '9', reason: 'Only Ada edited it; Raj and Tia are overloaded.' }, ctx);
  const mark = store.marks['page:9'];
  assert.equal(mark.status, 'open');
  assert.equal(mark.how, 'manual');
  assert.match(mark.task, /^No one can take this over: Only Ada edited it/);
  assert.equal(calls().length, 0);
  assert.equal(tools.proposeChecklistTask.effect, 'write'); // a person approves it
  await assert.rejects(tools.proposeChecklistTask.run({ ref: 'HR-9', reason: 'x y z' }, ctxFor([], { input, callId: 'c34' }).ctx), /not in this handover plan/);
});

test('change_page_owner refuses an uncountable owner; a fitting owner at the limit goes through, counted as the app', async () => {
  usePlan();
  const no = ctxFor([['POST', /approximate-count/, new Error('boom')], ['GET', /\/pages\/9$/, { ownerId: 'sam' }], ['POST', /permission\/check$/, { hasPermission: true }]], { input, callId: 'c35' });
  await assert.rejects(tools.changePageOwnerTool.run({ pageId: '9', accountId: 'ana' }, no.ctx), /Could not count/);
  assert.ok(!no.calls().some((c) => c.method === 'PUT'));
  const at = ctxFor([['POST', /approximate-count/, { count: 25 }]], { input, callId: 'c36' });
  await tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, at.ctx).catch(() => {});
  const count = at.calls().find((c) => /approximate-count/.test(c.url));
  assert.equal(count.who, 'app');
  assert.match(count.body.jql, /assignee = "ana"/);
});

test('propose_checklist_task: once per call (a replay writes no second mark), and never over a done item', async () => {
  const store = usePlan();
  let writes = 0;
  const setMark = deps.setMark;
  deps.setMark = async (...a) => { writes++; return setMark(...a); };
  try {
    const { ctx } = ctxFor([], { input, callId: 'c37' });
    await tools.proposeChecklistTask.run({ ref: '9', reason: 'Nobody fits.' }, ctx);
    const again = await tools.proposeChecklistTask.run({ ref: '9', reason: 'Nobody fits.' }, ctx);
    assert.equal(again.replayed, true);
    assert.equal(writes, 1);
  } finally {
    deps.setMark = setMark;
  }
  store.marks['page:9'] = { status: 'done', note: 'Owner changed by the agent to Ana', decision: { accountId: 'ana' } };
  // as store.js does: marks merge onto items the manager has not handled
  deps.withMarks = async (p) => ({ ...p, items: p.items.map((i) => (store.marks[i.id] && i.status !== 'done' ? { ...i, ...store.marks[i.id] } : i)) });
  await assert.rejects(tools.proposeChecklistTask.run({ ref: '9', reason: 'Nobody fits.' }, ctxFor([], { input, callId: 'c38' }).ctx), /already done/);
  assert.equal(store.marks['page:9'].status, 'done');
});

test('candidate_workload: a missing count is an error, never a fit', async () => {
  const { ctx } = ctxFor([['POST', /approximate-count/, {}]]);
  const r = await tools.candidateWorkload.run({ accountIds: ['ana'] }, ctx);
  assert.deepEqual(r.fits, []);
  assert.match(r.people[0].error, /no count/);
});

// ---------- #52: idle work items are closed, not handed over (a rule, not prompt wording) ----------
test('reassign_work_item refuses an idle item nobody else worked on, and writes nothing (Sprint 2 live eval, scenario 2)', async () => {
  usePlan();
  const { ctx, calls } = ctxFor([['GET', /\/issue\/DKD-1\?fields=updated/, { fields: { updated: '2026-03-02T10:00:00.000+0000' } }]], { input, callId: 'c40' });
  await assert.rejects(tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx), /DKD-1 has had no update for \d+ days \(more than 90\).*close_candidate/);
  assert.ok(!calls().some((c) => c.method === 'PUT'));
  assert.equal(calls().find((c) => /fields=updated/.test(c.url)).who, 'app');
});

test('an old item someone else worked on is still handed over', async () => {
  usePlan({ items: [{ id: 'jira:1', kind: 'jira', key: 'DKD-1', title: 'DKD-1', contributors: [{ accountId: 'ana', name: 'Ana' }], risk: { level: 'high', onlyYou: false, reasons: [] } }] });
  const { ctx, calls } = ctxFor([
    ['GET', /\/issue\/DKD-1\?fields=updated/, { fields: { updated: '2025-01-01T00:00:00.000+0000' } }],
    ['PUT', /\/issue\/DKD-1\/assignee$/, null],
    ['GET', /\/issue\/DKD-1\?fields=assignee/, { fields: { assignee: { accountId: 'ana' } } }],
  ], { input, callId: 'c41' });
  await tools.reassignWorkItem.run({ key: 'DKD-1', accountId: 'ana' }, ctx);
  assert.ok(calls().some((c) => c.method === 'PUT'));
});

test('get_work_item says when a plan item is idle', async () => {
  usePlan();
  const { ctx } = ctxFor([['GET', /\/issue\/DKD-1\?fields=summary/, { fields: { summary: 'Renew', updated: '2026-03-02T10:00:00.000+0000' } }]], { input });
  const r = await tools.getWorkItem.run({ key: 'DKD-1' }, ctx);
  assert.equal(r.idle, true);
  assert.equal(r.idleAfterDays, 90);
});

test('propose_checklist_task with close: true leaves a close task, not a hand-over task', async () => {
  const store = usePlan();
  await tools.proposeChecklistTask.run({ ref: 'DKD-1', reason: 'No update since March.', close: true }, ctxFor([], { input, callId: 'c42' }).ctx);
  assert.match(store.marks['jira:1'].task, /^Close or archive this rather than hand it over: No update since March\./);
});

test('idle needs a complete contributor list: an incomplete one, or one with only the leaver, is judged right', async () => {
  const old = '2026-03-02T10:00:00.000+0000';
  usePlan({ items: [{ id: 'jira:1', kind: 'jira', key: 'DKD-1', title: 'DKD-1', contributorsKnown: false, contributors: [], risk: { level: 'high', onlyYou: true, reasons: [] } }] });
  const unknown = ctxFor([['GET', /\/issue\/DKD-1\?fields=summary/, { fields: { updated: old } }]], { input });
  assert.equal((await tools.getWorkItem.run({ key: 'DKD-1' }, unknown.ctx)).idle, false);
  usePlan({ items: [{ id: 'jira:1', kind: 'jira', key: 'DKD-1', title: 'DKD-1', contributors: [{ accountId: 'sam', name: 'Sam' }, { name: 'no id' }], risk: { level: 'high', onlyYou: true, reasons: [] } }] });
  const leaverOnly = ctxFor([['GET', /\/issue\/DKD-1\?fields=summary/, { fields: { updated: old } }]], { input });
  assert.equal((await tools.getWorkItem.run({ key: 'DKD-1' }, leaverOnly.ctx)).idle, true);
});

test('get_work_item: a fresh item is not idle, an item outside the plan has no flag, an unreadable plan says unknown', async () => {
  usePlan();
  const fresh = ctxFor([['GET', /\/issue\/DKD-1\?fields=summary/, { fields: { updated: new Date().toISOString() } }]], { input });
  assert.equal((await tools.getWorkItem.run({ key: 'DKD-1' }, fresh.ctx)).idle, false);
  const other = ctxFor([['GET', /\/issue\/HR-9\?fields=summary/, { fields: { updated: '2020-01-01T00:00:00.000+0000' } }]], { input });
  assert.equal('idle' in (await tools.getWorkItem.run({ key: 'HR-9' }, other.ctx)), false);
  deps.getPlan = async () => { throw new Error('kvs down'); };
  const broken = ctxFor([['GET', /\/issue\/DKD-1\?fields=summary/, { fields: { updated: '2020-01-01T00:00:00.000+0000' } }]], { input });
  assert.equal((await tools.getWorkItem.run({ key: 'DKD-1' }, broken.ctx)).idle, null);
});

// ---------- hub precheck: the owner rules run before an approval is shown ----------
test('precheck: overloaded, capped and idle owners are refused with the reason; a fitting owner goes to a person', async () => {
  usePlan();
  const heavy = ctxFor([COUNT], { input });
  assert.match(await tools.changePageOwnerTool.precheck({ pageId: '9', accountId: 'tia' }, heavy.ctx), /27 open work items/);
  assert.equal(await tools.changePageOwnerTool.precheck({ pageId: '9', accountId: 'ana' }, heavy.ctx), undefined);
  const idle = ctxFor([COUNT, ['GET', /\/issue\/DKD-1\?fields=updated/, { fields: { updated: '2026-03-02T10:00:00.000+0000' } }]], { input });
  assert.match(await tools.reassignWorkItem.precheck({ key: 'DKD-1', accountId: 'ana' }, idle.ctx), /no update for \d+ days/);
  assert.match(await tools.reassignWorkItem.precheck({ key: 'HR-9', accountId: 'ana' }, idle.ctx), /not in this handover plan/);
  assert.match(await tools.reassignWorkItem.precheck({ key: 'DKD-1', accountId: 'ana" OR 1=1' }, idle.ctx), /Invalid accountId/);
  // read-only: no write and no mark
  assert.ok(![...heavy.calls(), ...idle.calls()].some((c) => c.method === 'PUT'));
});

test('precheck: the cap counts as a refusal too', async () => {
  usePlan();
  deps.withMarks = async (p) => ({ ...p, items: p.items.map((i) => ({ ...i, status: 'done', decision: { accountId: 'ana' } })).concat([1, 2, 3].map((n) => ({ id: `x${n}`, status: 'done', decision: { accountId: 'ana' } }))) });
  const { ctx } = ctxFor([], { input });
  assert.match(await tools.changePageOwnerTool.precheck({ pageId: '9', accountId: 'ana' }, ctx), /limit is 3/);
});

test('precheck: a storage or network failure is thrown, not returned to the model (the runtime logs it and refuses)', async () => {
  usePlan();
  deps.getPlan = async () => { throw new Error('KVS internal error 500 at shard-7'); };
  await assert.rejects(tools.changePageOwnerTool.precheck({ pageId: '9', accountId: 'ana' }, ctxFor([], { input }).ctx), /shard-7/);
  usePlan({ signedOff: { at: 'x' } });
  assert.match(await tools.changePageOwnerTool.precheck({ pageId: '9', accountId: 'ana' }, ctxFor([], { input }).ctx), /signed off/);
});

test('every tool describes its call in one line from the plan, for the timeline and approvals (hub #52)', async () => {
  usePlan();
  const ctx = { input: { planId: PLAN_ID }, asApp: () => ({}), asUser: () => ({}) };
  for (const t of Object.values(tools)) assert.equal(typeof t.describe, 'function', t.name);
  assert.equal(await tools.reassignWorkItem.describe({ key: 'DKD-1', accountId: 'sam' }, ctx), 'Reassign DKD-1 Renew to Sam');
  assert.match(await tools.commentOnRequestTool.describe({ body: 'Hello requester' }, ctx), /"Hello requester"/);
});

test('describe without a plan throws, so the approval shows the exact arguments, never a guessed name', async () => {
  usePlan();
  deps.getPlan = async () => null;
  await assert.rejects(tools.reassignWorkItem.describe({ key: 'DKD-1', accountId: 'sam' }, { input: { planId: PLAN_ID } }), /no plan/);
});

test('write_handover_page takes the plan page lock: while the app writes the page, the agent waits (Fable S4)', async () => {
  const store = usePlan();
  store.lockHeld = true;
  const { ctx, calls } = ctxFor([], { input, callId: 'c50' });
  await assert.rejects(tools.writeHandoverPage.run({ summary: 'Sam owns two items.' }, ctx), /being written by the app right now/);
  assert.equal(calls().length, 0);
});

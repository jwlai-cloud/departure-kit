// The map's security rules (review of PR #34): no unfiltered read, filter for the caller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPerson } from './map.js';

function client(routes, { consent = false } = {}) {
  const calls = [];
  const handle = (product) => async (path, opts = {}) => {
    const url = decodeURIComponent(path.value ?? String(path));
    const method = opts.method ?? 'GET';
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ product, method, url, body });
    if (consent && product === 'confluence') throw Object.assign(new Error('Authentication Required'), { name: 'NEEDS_AUTHENTICATION_ERR' });
    const hit = routes.find(([m, re]) => m === method && re.test(url));
    if (!hit) return { ok: false, status: 404, text: async () => `no fake for ${method} ${url}` };
    const out = typeof hit[2] === 'function' ? hit[2](url, body) : hit[2];
    if (out instanceof Error) return { ok: false, status: 500, text: async () => out.message };
    return { ok: true, status: 200, text: async () => JSON.stringify(out) };
  };
  return { calls, requestJira: handle('jira'), requestConfluence: handle('confluence') };
}

const PAGES = [
  ['GET', /search\/jql/, { issues: [] }],
  ['GET', /content\/search/, { results: [{ id: '1', title: 'Open page', _links: { webui: '/p/1' } }, { id: '2', title: 'Secret page', _links: { webui: '/p/2' } }] }],
  ['GET', /\/pages\/[12]\/versions/, { results: [{ authorId: 'ada' }] }],
  ['GET', /\/pages\/1$/, { title: 'Open page', ownerId: 'ada', authorId: 'ada' }],
  ['GET', /\/pages\/2$/, { title: 'Secret page', ownerId: 'ada', authorId: 'ada' }],
  ['GET', /\/rest\/api\/3\/user\?accountId=ada/, { accountId: 'ada', displayName: 'Ada', accountType: 'atlassian', active: true }],
];

test('there is no unfiltered path: mapping needs the signed-in person', async () => {
  const app = client(PAGES);
  await assert.rejects(mapPerson({ user: app, app, accountId: 'ada', siteUrl: 'https://s' }), /viewerId/);
  assert.equal(app.calls.length, 0);
});

test('without Confluence consent, pages are read as the app and filtered for the caller, not anyone else', async () => {
  const checked = [];
  const app = client([...PAGES, ['POST', /\/content\/(\d)\/permission\/check$/, (url, body) => {
    checked.push(body.subject.identifier);
    return { hasPermission: !url.includes('/content/2/') };
  }]]);
  const user = client(PAGES, { consent: true });
  const r = await mapPerson({ user, app, accountId: 'ada', siteUrl: 'https://s', viewerId: 'caller' });
  const pages = r.items.filter((i) => i.kind === 'page').map((i) => i.title);
  assert.deepEqual(pages, ['Open page']);
  assert.deepEqual([...new Set(checked)], ['caller']);
  assert.match(r.sources.pages, /filtered to the 1 of 2 pages you can read/);
});

test('if the permission check fails, the pages are hidden and the plan says so', async () => {
  const app = client([...PAGES, ['POST', /permission\/check$/, new Error('scope does not match')]]);
  const user = client(PAGES, { consent: true });
  const r = await mapPerson({ user, app, accountId: 'ada', siteUrl: 'https://s', viewerId: 'caller' });
  assert.equal(r.items.filter((i) => i.kind === 'page').length, 0);
  assert.match(r.sources.pages, /permission check failed for 2 of 2 pages/);
});

test('if the name lookup fails, items lose "only you" instead of looking unshared', async () => {
  const routes = [
    ['GET', /search\/jql/, { issues: [{ id: '9', key: 'DKD-9', fields: { summary: 'x', reporter: { accountId: 'bob' }, comment: { total: 0, comments: [] } } }] }],
    ['GET', /content\/search/, { results: [] }],
    ['GET', /\/rest\/api\/3\/user\?accountId=/, new Error('boom')],
  ];
  const c = client(routes);
  const r = await mapPerson({ user: c, app: c, accountId: 'ada', siteUrl: 'https://s', viewerId: 'caller' });
  const item = r.items.find((i) => i.key === 'DKD-9');
  assert.equal(item.contributorsKnown, false);
});

test('names: one lookup per person, app and deactivated accounts flagged', async () => {
  const { names } = await import('./map.js');
  const c = client([
    ['GET', /user\?accountId=ana$/, { displayName: 'Ana', accountType: 'atlassian', active: true }],
    ['GET', /user\?accountId=bot$/, { displayName: 'Departure Kit', accountType: 'app', active: true }],
    ['GET', /user\?accountId=old$/, { displayName: 'Former user', accountType: 'atlassian', active: false }],
  ]);
  const r = await names(c, ['ana', 'bot', 'old', 'ana']);
  assert.deepEqual(r.ana, { name: 'Ana', app: false });
  assert.equal(r.bot.app, true);
  assert.equal(r.old.app, true);
  assert.equal(r.failed, false);
  assert.equal(c.calls.length, 3);
});

test('names: people past the lookup cap, or not found, count as unknown', async () => {
  const { names } = await import('./map.js');
  const ids = Array.from({ length: 61 }, (_, n) => `u${n}`);
  const c = client([['GET', /user\?accountId=u\d+$/, { displayName: 'X', accountType: 'atlassian', active: true }]]);
  assert.equal((await names(c, ids)).failed, true);
  const missing = client([]); // every lookup 404s
  assert.equal((await names(missing, ['ghost'])).failed, true);
});

test('every graph query mapPerson sends is a curated field, word for word: no own Cypher (ADR 0007)', async () => {
  const CURATED = { atlassianUserAssignedJiraWorkItems: 'userId', atlassianUserGoalsAndProjects: 'userId', atlassianUserInTeams: 'userId', atlassianTeamMembers: 'teamAri' };
  // Written out here, not imported, so a change to a query shows up as a test change (Fable A2).
  const FIELDS = {
    atlassianUserAssignedJiraWorkItems: '__typename ... on Node { id }',
    atlassianUserGoalsAndProjects: '__typename ... on AtlassianGoal { id name key url dueDateEndedAt archived } ... on AtlassianProject { id name key url dueDateEndedAt }',
    atlassianUserInTeams: '__typename ... on AtlassianTeam { id displayName profileUrl }',
    atlassianTeamMembers: '__typename ... on AtlassianUser { id accountId name }',
  };
  const sent = [];
  const c = client(PAGES);
  // The fake hooks requestTeamworkGraph itself, the one way out to the graph (src/atlassian.js graph()).
  c.requestTeamworkGraph = async (q, v, op) => {
    sent.push({ q, op });
    const field = op.replace(/^departurekit_/, '');
    const nodes = field === 'atlassianUserInTeams' ? [{ __typename: 'Team', id: 'ari:cloud:identity::team/1' }] : [];
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { [field]: { edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false } } } }) };
  };
  await mapPerson({ user: c, app: c, accountId: 'ada', siteUrl: 'https://s', viewerId: 'boss' });
  assert.deepEqual(new Set(sent.map((x) => x.op)), new Set(Object.keys(CURATED).map((f) => `departurekit_${f}`)));
  for (const { q, op } of sent) {
    const field = op.replace(/^departurekit_/, '');
    assert.ok(CURATED[field], op);
    assert.equal(q, `query departurekit_${field}($v: ID!, $after: String) { ${field}(${CURATED[field]}: $v, first: 25, after: $after) { edges { node { ${FIELDS[field]} } } pageInfo { hasNextPage endCursor } } }`);
  }
});

test('graph nodes come with names: goals and projects, teams and teammates (Fable A2)', async () => {
  const c = client([...PAGES, ['GET', /\/rest\/api\/3\/user\?accountId=/, (url) => ({ accountId: /accountId=(\w+)/.exec(url)[1], displayName: 'Jira name', accountType: 'atlassian', active: true })]]);
  const NODES = {
    atlassianUserGoalsAndProjects: [
      { __typename: 'AtlassianGoal', id: 'ari:cloud:townsquare::goal/g1', name: 'Cut churn by 10%', key: 'GOAL-1', url: 'https://home/goal/1', dueDateEndedAt: '2026-12-31T00:00:00Z' },
      { __typename: 'AtlassianProject', id: 'ari:cloud:townsquare::project/p1', name: '', key: 'PRJ-7', url: 'javascript:alert(1)', dueDateEndedAt: 'soon' },
      { __typename: 'AtlassianGoal', id: 'ari:cloud:townsquare::goal/old', name: 'Old goal', archived: true },
      { __typename: 'SomethingNew' }, // no fragment matched: no id, dropped
    ],
    atlassianUserInTeams: [{ __typename: 'AtlassianTeam', id: 'ari:cloud:identity::team/t1', displayName: 'Billing', profileUrl: 'https://home/team/t1' }, { __typename: 'Other' }],
    atlassianTeamMembers: [{ __typename: 'AtlassianUser', id: 'ari:cloud:identity::user/raj', accountId: 'raj', name: 'Raj Patel' }],
  };
  c.requestTeamworkGraph = async (q, v, op) => {
    const field = op.replace(/^departurekit_/, '');
    return { ok: true, status: 200, text: async () => JSON.stringify({ data: { [field]: { edges: (NODES[field] ?? []).map((node) => ({ node })), pageInfo: { hasNextPage: false } } } }) };
  };
  const { items, teammates } = await mapPerson({ user: c, app: c, accountId: 'ada', siteUrl: 'https://s', viewerId: 'boss' });
  const goal = items.find((i) => i.kind === 'goal');
  assert.deepEqual([goal.title, goal.url, goal.dueDate], ['Cut churn by 10%', 'https://home/goal/1', '2026-12-31']);
  const project = items.find((i) => i.kind === 'project');
  assert.deepEqual([project.title, project.url, project.dueDate], ['Project PRJ-7', '', '']); // no name: the key; a javascript: link and a junk date dropped
  assert.equal(items.filter((i) => i.kind === 'goal').length, 1); // archived and id-less nodes left out
  assert.equal(items.filter((i) => i.kind === 'team').length, 1);
  const team = items.find((i) => i.kind === 'team');
  assert.deepEqual([team.title, team.url], ['Billing', 'https://home/team/t1']);
  assert.deepEqual(teammates.map((t) => [t.accountId, t.name]), [['raj', 'Raj Patel']]);
});

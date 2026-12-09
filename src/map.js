// Map a person's work (ADR 0007 curated queries, as the signed-in manager per ADR 0004).
// Teamwork Graph finds what the person owns; Jira and Confluence REST fill in the
// details (title, status, due date) and the co-contributors. Each source is tried on
// its own, and the plan records which source answered, so an empty graph answer
// ("HTTP 200, empty list") is never mistaken for "owns nothing".
import { route, jira, confluence, graph, rethrowAuth, isConsentError } from './atlassian.js';

const MAX_ISSUES = 50;
const MAX_PAGES = 30;

const userAri = (accountId) => `ari:cloud:identity::user/${accountId}`;
const lastPart = (ari) => String(ari ?? '').split('/').pop();

// ---------- Teamwork Graph (curated queries) ----------

// Each graph read returns { ok, nodes, error }. Errors never stop the map.
async function tryGraph(fn) {
  try {
    return { ok: true, nodes: await fn() };
  } catch (e) {
    rethrowAuth(e, 'Teamwork Graph');
    console.warn(`graph read failed: ${e.message}`);
    return { ok: false, nodes: [], error: e.message };
  }
}

export const GRAPH = {
  assigned: (client, accountId) => tryGraph(() => curated(client, 'atlassianUserAssignedJiraWorkItems', 'userId', userAri(accountId))),
  goalsAndProjects: (client, accountId) => tryGraph(() => curated(client, 'atlassianUserGoalsAndProjects', 'userId', userAri(accountId))),
  teams: (client, accountId) => tryGraph(() => curated(client, 'atlassianUserInTeams', 'userId', userAri(accountId))),
  teamMembers: (client, teamAri) => tryGraph(() => curated(client, 'atlassianTeamMembers', 'teamAri', teamAri)),
};

// Node fields per curated query, from the site's Teamwork Graph schema
// (GET /gateway/api/graphql/twg/schema on the dev site, 2026-12-09, Fable A2):
// - atlassianUserGoalsAndProjects: union AtlassianGoal | AtlassianProject (name, key, url, dueDateEndedAt)
// - atlassianUserInTeams: union of AtlassianTeam (displayName, profileUrl)
// - atlassianTeamMembers: union of AtlassianUser (accountId, name)
// Work items only need their ID: details come from Jira.
// Links from the graph are shown in the app and on the handover page: https only.
const safeUrl = (u) => (/^https:\/\//i.test(String(u ?? '')) ? String(u) : '');
// A due date the risk rules can read (YYYY-MM-DD), or none.
const isoDay = (d) => (/^\d{4}-\d{2}-\d{2}/.test(String(d ?? '')) ? String(d).slice(0, 10) : '');

export const NODE_FIELDS = {
  atlassianUserAssignedJiraWorkItems: '__typename ... on Node { id }',
  atlassianUserGoalsAndProjects: '__typename ... on AtlassianGoal { id name key url dueDateEndedAt archived } ... on AtlassianProject { id name key url dueDateEndedAt }',
  atlassianUserInTeams: '__typename ... on AtlassianTeam { id displayName profileUrl }',
  atlassianTeamMembers: '__typename ... on AtlassianUser { id accountId name }',
};

async function curated(client, field, argName, value) {
  // The graph rejects a query without an operation name shaped company_operation (seen on the dev site).
  const q = `query departurekit_${field}($v: ID!, $after: String) { ${field}(${argName}: $v, first: 25, after: $after) { edges { node { ${NODE_FIELDS[field]} } } pageInfo { hasNextPage endCursor } } }`;
  const out = [];
  let after = null;
  for (let i = 0; i < 4; i++) {
    const data = await graph(client, q, { v: value, after }, `departurekit_${field}`);
    const conn = data?.[field];
    out.push(...(conn?.edges ?? []).map((e) => e.node).filter(Boolean));
    if (!conn?.pageInfo?.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }
  return out;
}

// ---------- Jira REST ----------

export const ISSUE_FIELDS = 'summary,status,priority,duedate,project,issuetype,labels,reporter,comment';

export function issueItem(i, siteUrl) {
  const f = i.fields ?? {};
  const people = new Map();
  const add = (u) => u?.accountId && people.set(u.accountId, { accountId: u.accountId, name: u.displayName, count: (people.get(u.accountId)?.count ?? 0) + 1 });
  // Reporter and commenters. Not the creator: whoever filed the ticket for someone else
  // (or the demo loader) did not work on it.
  add(f.reporter);
  for (const c of f.comment?.comments ?? []) add(c.author);
  return {
    id: `jira:${i.id}`,
    kind: 'jira',
    issueId: i.id,
    key: i.key,
    title: `${i.key} ${f.summary ?? ''}`.trim(),
    url: `${siteUrl}/browse/${i.key}`,
    // Jira's own status. `status` on a plan item is the handover state (open/done/failed).
    jiraStatus: f.status?.name ?? '',
    priority: f.priority?.name ?? '',
    dueDate: f.duedate ?? '',
    project: f.project?.key ?? '',
    customerFacing: f.project?.projectTypeKey === 'service_desk' || (f.labels ?? []).includes('customer'),
    contributors: [...people.values()],
    // Only the first page of comments comes with the search; more means we do not know everyone.
    contributorsKnown: (f.comment?.total ?? 0) <= (f.comment?.comments ?? []).length,
  };
}

export async function jiraIssues(client, jql) {
  const res = await jira(client, route`/rest/api/3/search/jql?jql=${jql}&fields=${ISSUE_FIELDS}&maxResults=${MAX_ISSUES}`);
  return res.issues ?? [];
}

export const assignedJql = (accountId) => `assignee = "${accountId}" AND statusCategory != Done ORDER BY priority DESC, duedate ASC`;
export const idsJql = (ids) => `id in (${ids.join(',')}) AND statusCategory != Done`;

// ---------- Confluence REST ----------

async function pagesByCql(client, cql) {
  const res = await confluence(client, route`/wiki/rest/api/content/search?cql=${cql}&limit=${MAX_PAGES}`);
  return (res.results ?? []).map((p) => ({ id: String(p.id), title: p.title, base: res._links?.base ?? '', webui: p._links?.webui ?? '' }));
}

async function pageItem(client, p, siteUrl) {
  // Version authors are the page's co-contributors. ownerId comes from v2.
  const [page, versions] = await Promise.all([
    confluence(client, route`/wiki/api/v2/pages/${p.id}`),
    confluence(client, route`/wiki/api/v2/pages/${p.id}/versions?limit=50`).catch(() => null),
  ]);
  const people = new Map();
  for (const v of versions?.results ?? []) {
    if (v.authorId) people.set(v.authorId, { accountId: v.authorId, count: (people.get(v.authorId)?.count ?? 0) + 1 });
  }
  return {
    id: `page:${p.id}`,
    kind: 'page',
    pageId: p.id,
    title: page.title ?? p.title,
    url: `${siteUrl}/wiki${page._links?.webui ?? p.webui}`,
    pageStatus: page.status ?? '',
    ownerId: page.ownerId ?? '',
    authorId: page.authorId ?? '',
    spaceId: page.spaceId ?? '',
    contributors: [...people.values()],
    // Known only if the read worked and nothing was left on a next page.
    contributorsKnown: Array.isArray(versions?.results) && !versions?._links?.next,
  };
}

// Pages the person owns or created and that are still current.
export const ownedPagesCql = (accountId) => `type = page AND (creator = "${accountId}" OR contributor = "${accountId}") ORDER BY lastmodified DESC`;

// ---------- names ----------

// -> { [accountId]: { name, app } }, plus a non-enumerable `failed` flag if a lookup failed.
// One call per person: the bulk endpoint needs repeated accountId parameters, which a
// route template escapes (it silently failed on the dev site).
// ponytail: up to 60 parallel lookups; enough for one handover. Batch if plans grow.
export async function names(client, accountIds) {
  const all = [...new Set(accountIds.filter(Boolean))];
  const ids = all.slice(0, 60);
  const out = {};
  // People past the cap are not looked up: treat that like a failed lookup.
  let failed = all.length > ids.length;
  await Promise.all(
    ids.map(async (id) => {
      try {
        const u = await jira(client, route`/rest/api/3/user?accountId=${id}`);
        // Deactivated people ("Former user") cannot take over work: treated like apps.
        out[id] = { name: u.displayName, app: u.accountType === 'app' || u.active === false };
      } catch (e) {
        // A 404 may also mean a profile the app cannot see: count it as unknown, not as "nobody".
        console.warn(`user lookup failed: ${e.message.slice(0, 200)}`);
        failed = true;
      }
    }),
  );
  Object.defineProperty(out, 'failed', { value: failed });
  return out;
}

// ---------- the map ----------

// -> { items, teammates, sources: { jira, pages, goals, teams } }
// Can `viewerId` do `operation` on this page? Asked as the app, so it works without the
// viewer's Confluence consent. -> { ok, error? }. Fails closed: an error counts as "no".
export async function canOnPage(app, pageId, viewerId, operation = 'read') {
  try {
    const r = await confluence(app, route`/wiki/rest/api/content/${pageId}/permission/check`, { body: { subject: { type: 'user', identifier: viewerId }, operation } });
    return { ok: r?.hasPermission === true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// `viewerId` (required): the signed-in person the map is for, from the resolver context.
// Every read either runs as them, or, for Confluence when their consent is missing, as the
// app filtered to what they may read. There is no unfiltered path (security review of PR #34).
export async function mapPerson({ user, app, accountId, siteUrl, viewerId }) {
  if (!viewerId) throw new Error('mapPerson needs the signed-in person (viewerId).');
  const sources = {};

  // 1. Jira work items: graph first, REST for details. REST alone if the graph gives nothing.
  const g = await GRAPH.assigned(user, accountId);
  const graphIssueIds = g.nodes.map((n) => lastPart(n.id)).filter((x) => /^\d+$/.test(x));
  let issues = [];
  if (graphIssueIds.length) {
    issues = await jiraIssues(user, idsJql(graphIssueIds.slice(0, MAX_ISSUES)));
    sources.jira = `Teamwork Graph (${graphIssueIds.length} found), details from Jira`;
  }
  if (!issues.length) {
    issues = await jiraIssues(user, assignedJql(accountId));
    sources.jira = g.ok ? 'Jira search (the graph returned none)' : 'Jira search (graph read failed)';
  }

  // 2. Confluence pages: REST (CQL), then keep the ones the person owns or wrote most of.
  // A Jira-side app cannot ask for the person's Confluence consent (the "Allow access"
  // prompt on a Jira page covers Jira only; found on the dev site). Then read as the app
  // and keep only pages the viewer may read (ADR 0006).
  let pages = [];
  const readPages = async (client, label) => {
    const found = await pagesByCql(client, ownedPagesCql(accountId));
    let list = await Promise.all(found.map((p) => pageItem(client, p, siteUrl).catch(() => null)));
    list = list.filter((p) => p && (p.ownerId === accountId || p.authorId === accountId || p.contributors.some((c) => c.accountId === accountId)));
    sources.pages = label;
    return list;
  };
  try {
    try {
      pages = await readPages(user, 'Confluence search');
    } catch (e) {
      if (!isConsentError(e)) throw e;
      const all = await readPages(app, '');
      const checks = await Promise.all(all.map((p) => canOnPage(app, p.pageId, viewerId)));
      pages = all.filter((_, n) => checks[n].ok);
      const failed = checks.filter((c) => c.error);
      if (failed.length) console.warn(`page permission check failed for ${failed.length} of ${all.length} pages: ${failed[0].error.slice(0, 200)}`);
      sources.pages = failed.length
        ? `Confluence search as the app; the permission check failed for ${failed.length} of ${all.length} pages, so they are hidden`
        : `Confluence search as the app, filtered to the ${pages.length} of ${all.length} pages you can read`;
    }
  } catch (e) {
    rethrowAuth(e, 'Confluence page search');
    console.warn(`page search failed: ${e.message}`);
    sources.pages = `Confluence search failed: ${e.message.slice(0, 120)}`;
  }

  // 3. Goals and projects (Atlas): graph only. They become checklist tasks.
  const gp = await GRAPH.goalsAndProjects(user, accountId);
  const goals = gp.nodes.filter((n) => n?.id && !n.archived).map((n) => ({
    id: `graph:${n.id}`,
    kind: /goal/i.test(n.__typename) || /:goal\//.test(n.id) ? 'goal' : 'project',
    title: n.name || `${/goal/i.test(n.__typename) ? 'Goal' : 'Project'} ${n.key ?? lastPart(n.id)}`,
    url: safeUrl(n.url),
    dueDate: isoDay(n.dueDateEndedAt),
    ari: n.id,
    contributors: [],
    contributorsKnown: false, // ponytail: goal/project contributors not read yet; add a graph query if only-you matters here
  }));
  sources.goals = gp.ok ? `Teamwork Graph (${goals.length})` : `Teamwork Graph read failed`;

  // 4. Teams and teammates: graph only.
  const t = await GRAPH.teams(user, accountId);
  const teams = t.nodes.filter((n) => n?.id).map((n) => ({ id: `team:${n.id}`, kind: 'team', title: n.displayName || `Team ${lastPart(n.id)}`, url: safeUrl(n.profileUrl) || (siteUrl ? `${siteUrl}/people/team/${lastPart(n.id)}` : ''), ari: n.id, contributors: [] }));
  const mates = new Map();
  for (const team of teams.slice(0, 5)) {
    const m = await GRAPH.teamMembers(user, team.ari);
    for (const n of m.nodes) {
      const id = n.accountId ?? lastPart(n.id);
      if (id && id !== accountId) mates.set(id, { accountId: id, name: n.name || undefined });
    }
  }
  sources.teams = t.ok ? `Teamwork Graph (${teams.length} teams, ${mates.size} teammates)` : 'Teamwork Graph read failed';

  const items = [...issues.map((i) => issueItem(i, siteUrl)), ...pages, ...goals, ...teams];
  // Fill in names for everyone we only know by ID.
  const all = items.flatMap((i) => (i.contributors ?? []).map((c) => c.accountId)).concat([...mates.keys()]);
  const known = await names(app, all);
  // App (bot) accounts are not people who can hold knowledge: drop them as contributors.
  // Jira's user lookup leaves out app accounts (seen on the dev site: the app that created
  // the demo pages came back nameless). So a contributor with no known name is dropped,
  // not suggested as "Unknown user".
  const person = (c) => !!(c.name || known[c.accountId]?.name) && !known[c.accountId]?.app;
  for (const i of items) {
    const had = (i.contributors ?? []).length;
    i.contributors = (i.contributors ?? []).filter(person).map((c) => ({ ...c, name: c.name ?? known[c.accountId].name }));
    // If the lookup failed, dropped contributors may be real people: do not call it "only you".
    if (known.failed && had > i.contributors.length) i.contributorsKnown = false;
  }
  const teammates = [...mates.values()].filter(person).map((m) => ({ ...m, name: m.name ?? known[m.accountId].name }));
  // True if at least one graph read answered (even with nothing). False means retry is worth offering.
  return { items, teammates, sources, graphOk: g.ok || gp.ok || t.ok };
}

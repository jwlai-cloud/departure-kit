// Handover agent tools (#22), in the shape of the shared tool contract
// (hub packages/shared/agent/README.md, shared ADR 0008).
// AI investigates and proposes. Rules decide. People approve. Every step is logged.
//
// Until the shared runtime is vendored, these are plain objects that tests call
// directly with a fake ctx. Arguments come from the model, so every ID is checked
// against a strict pattern before it reaches a query or a path.
import { route, jira, confluence } from '../atlassian.js';
import { mapPerson, canOnPage } from '../map.js';
import { OVERLOAD_AT, isOverloaded, openCount, mustFit, ruleError } from './workload.js';
import { IDLE_DAYS, isIdle, mustNotBeIdle } from './idle.js';
import { reassignIssue, changePageOwnerFor, upsertHandoverPage } from '../execute.js';
import { commentOnRequest, resolveRequest } from '../jsm.js';
import { handoverStorage } from '../lib/handover.js';
import { deps } from './deps.js';
import { describeCall } from './describe.js';
import { OUTCOMES } from './outcomes.js';

const ACCOUNT = '^[A-Za-z0-9:_-]{1,128}$';
const ISSUE_KEY = '^[A-Z][A-Z0-9_]{0,19}-[0-9]{1,9}$';
const PAGE_ID = '^[0-9]{1,20}$';
const UUID = '^[0-9a-f-]{36}$';

function must(pattern, value, what) {
  if (typeof value !== 'string' || !new RegExp(pattern).test(value)) throw ruleError(`Invalid ${what}: ${String(value).slice(0, 40)}`);
  return value;
}
const clip = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));
const str = (pattern, description) => ({ type: 'string', pattern, description });
// Reads run as the person the run belongs to (ctx.asUser(): offline impersonation for the
// read scopes marked in the manifest, shared ADR 0009), so results respect what they may
// see. No fallback to the app: a run with no person fails instead of quietly reading more.
// Writes run as the app (ctx.asApp()) behind the approval gate; ctx.approvedBy says who
// approved. A JSM-triggered run starts as the person who raised the request.
const reader = (ctx) => ctx.asUser();

// Every write is scoped to the run's plan: it must exist, must not be signed off, and the
// target must be one of its items. The approval gate is the second line, not the only one.
async function planFor(ctx, { allowSignedOff = false } = {}) {
  const planId = must(UUID, ctx.input?.planId, 'run planId');
  const plan = await deps.getPlan(planId);
  if (!plan) throw new Error(`No plan ${planId}.`);
  if (plan.signedOff && !allowSignedOff) throw ruleError('This handover is signed off; no more changes.');
  return plan;
}
const inPlan = (plan, pred, what) => {
  if (!plan.items.some(pred)) throw ruleError(`${what} is not in this handover plan.`);
};

// After an approved write, mark the plan item done, so the plan view and the handover
// page show it. Stored as its own key (store.js), merged on read: never a read-modify-
// write of the plan, which the manager may be changing at the same moment. Best effort:
// the write already happened and its result is already recorded.
async function markItem(ctx, plan, pred, accountId, note) {
  const item = plan.items.find(pred);
  if (!item) return;
  const name = nameOf(plan, accountId);
  // Not best effort: the per-person cap counts these marks, so a lost mark could let one
  // person exceed it. A failure here fails the call; its retry repeats an idempotent write.
  await deps.setMark(plan.id, item.id, { status: 'done', note: `${note} ${name}`, how: 'agent', by: ctx.approvedBy ?? 'agent', at: new Date().toISOString(), decision: { accountId, name } });
}
// How many people other than the leaver worked on a plan item, as the map found it; null
// if the map's list is incomplete (contributorsKnown false), so "nobody" is never guessed.
const othersOn = (plan, item) => (item?.contributorsKnown === false ? null : (item?.contributors ?? []).filter((c) => c.accountId && c.accountId !== plan.leaver?.accountId).length);

// A display name for an account ID, from what the plan already knows.
function nameOf(plan, accountId) {
  for (const i of plan.items) for (const p of [i.decision, i.suggestion, ...(i.alternatives ?? []), ...(i.contributors ?? [])]) if (p?.accountId === accountId && p.name) return p.name;
  return (plan.teammates ?? []).find((t) => t.accountId === accountId)?.name ?? accountId;
}

// Rules decide, not the model: no one person takes over more than OWNER_CAP items of one
// handover through the agent. Counted on the plan as people see it (manual and agent
// changes), so a batch of approvals is checked one by one as each lands.
const OWNER_CAP = 3; // not exported: tools.js exports tools only
async function underCap(plan, accountId, itemId) {
  const items = (await deps.withMarks(plan)).items;
  const held = items.filter((i) => i.id !== itemId && i.status === 'done' && i.decision?.accountId === accountId).length;
  if (held >= OWNER_CAP) throw ruleError(`This person already takes over ${held} items of this handover (the limit is ${OWNER_CAP}). Pick someone else, or leave it to the manager.`);
}

// The owner rules for a change tool: the per-person cap (OWNER_CAP), the workload rule (#53)
// and, for work items, the idle rule (#52). Throws the reason. Used twice: as the precheck,
// so a manager never sees an approval these rules would refuse, and again in run(), because
// things change between the precheck and the approved write.
async function ownerRules(ctx, plan, item, accountId) {
  if (item.kind === 'jira') {
    // Idle items are closed, not handed over. Fails open on a read error, unlike the workload
    // rule: handing over an old item is the safe side (ADR 0010).
    const fresh = await jira(ctx.asApp(), route`/rest/api/3/issue/${item.key}?fields=updated`).catch((e) => {
      ctx.log?.({ msg: 'idle check skipped: could not read the last update', key: item.key, error: clip(e.message, 120) });
      return null;
    });
    mustNotBeIdle(item.key, { updated: fresh?.fields?.updated, others: othersOn(plan, item) });
  }
  await underCap(plan, accountId, item.id);
  mustFit(await countOpen(ctx, accountId), nameOf(plan, accountId));
}

// precheck(args, ctx) for a change tool: the reason to refuse, or undefined to ask a person.
const ownerPrecheck = (find) => async (args, ctx) => {
  try {
    must(ACCOUNT, args.accountId, 'accountId');
    const plan = await planFor(ctx);
    inPlan(plan, find(args), 'That item');
    await ownerRules(ctx, plan, plan.items.find(find(args)), args.accountId);
    return undefined;
  } catch (e) {
    // Only the rules' own refusals go to the model. Anything else (storage, network) is
    // thrown: the runtime logs it and refuses with a generic reason.
    if (e.rule) return e.message;
    throw e;
  }
};
const jiraItem = ({ key }) => (i) => i.kind === 'jira' && i.key === key;
const pageItem = ({ pageId }) => (i) => i.kind === 'page' && i.pageId === pageId;

// Retry-safe writes: the result is stored under ctx.idempotencyKey (its own key) right
// after the write, so a step re-run after a crash returns it instead of writing twice.
async function once(ctx, fn, after) {
  const key = ctx.idempotencyKey ?? `${ctx.runId}:${ctx.callId}`;
  const done = await deps.getWrite(key);
  if (done) return { ...done, replayed: true };
  const result = await fn();
  // Mark first, then record: a crash between the two re-runs the write on retry, which is
  // harmless (same owner, read back again), and the mark is never lost.
  if (after) await after(result);
  await deps.setWrite(key, result);
  return result;
}

// Open, assigned work items for one person, as the app (a count only).
const countOpen = (ctx, accountId) => openCount((id) => jira(ctx.asApp(), route`/rest/api/3/search/approximate-count`, { body: { jql: `assignee = "${id}" AND statusCategory != Done` } }), accountId);

const siteOf = async (ctx) => String((await jira(ctx.asApp(), route`/rest/api/3/serverInfo`)).baseUrl ?? '').replace(/\/$/, '');

// ---------- read ----------

// One readable line per call for the timeline and the approval prompt (hub #52): names and
// titles from the plan. The runtime calls it in agent.view(); any failure shows the JSON.
// No plan, no line: the runtime then shows the exact arguments rather than a guessed name.
const describing = (tool) => async (args, ctx) => {
  const plan = ctx.input?.planId ? await deps.getPlan(ctx.input.planId) : null;
  if (!plan) throw new Error('no plan to describe from');
  return describeCall(tool, args, plan);
};

export const walkPersonGraph = {
  name: 'walk_person_graph',
  describe: describing('walk_person_graph'),
  description:
    "Map everything a person owns or is assigned: open Jira work items, Confluence pages they created or edited, Atlassian goals and projects, and teams. Uses the Teamwork Graph first, then Jira and Confluence search. Returns each item with its reference (work item key, page ID or graph ARI), the other people who touched it (contributorsKnown=false means not checked), the person's teammates, and which source answered. Call this first.",
  effect: 'read',
  schema: { type: 'object', properties: { accountId: str(ACCOUNT, 'Atlassian account ID of the person') }, required: ['accountId'], additionalProperties: false },
  async run({ accountId }, ctx) {
    must(ACCOUNT, accountId, 'accountId');
    // The runtime enforces the schema (hub #27); these checks stay as a second line, and
    // add what a schema cannot say: the agent maps the run's leaver and nobody else.
    if (!ctx.input?.leaverId || accountId !== ctx.input.leaverId) throw new Error('walk_person_graph maps only the leaver of this plan.');
    if (!ctx.input?.viewerId) throw new Error('This run has no manager to read for.');
    const siteUrl = await siteOf(ctx);
    const { items, teammates, sources } = await mapPerson({ user: reader(ctx), app: ctx.asApp(), accountId, siteUrl, viewerId: ctx.input?.viewerId });
    // ponytail: 25 items x 3 contributors keeps the result near 8 KB (tested). Page through if a person owns more.
    return {
      sources,
      total: items.length,
      items: items.slice(0, 25).map((i) => {
        const ref = i.key ?? i.pageId ?? i.ari;
        return {
          cite: ctx.cite(ref),
          kind: i.kind,
          ref,
          itemId: i.id, // the plan's ID for this item: use it in write_handover_page questions
          title: clip(i.title, 80),
          status: i.jiraStatus || i.pageStatus || undefined,
          priority: i.priority || undefined,
          due: i.dueDate || undefined,
          customerFacing: i.customerFacing || undefined,
          contributorsKnown: i.contributorsKnown !== false && !['goal', 'project', 'team'].includes(i.kind),
          contributors: (i.contributors ?? []).filter((c) => c.accountId !== accountId).slice(0, 3).map((c) => ({ accountId: c.accountId, name: clip(c.name, 40), count: c.count ?? 1 })),
        };
      }),
      teammates: teammates.slice(0, 15).map((t) => ({ accountId: t.accountId, name: clip(t.name, 40) })),
    };
  },
};

// For an item of this run's plan: idle true/false, or null if the plan can't be read.
async function idleFlag(ctx, key, updated) {
  if (!ctx.input?.planId) return {};
  const plan = await deps.getPlan(ctx.input.planId).catch(() => undefined);
  if (plan === undefined) return { idle: null, idleAfterDays: IDLE_DAYS };
  const item = plan?.items?.find((x) => x.kind === 'jira' && x.key === key);
  return item ? { idle: isIdle({ updated, others: othersOn(plan, item) }), idleAfterDays: IDLE_DAYS } : {};
}

export const getWorkItem = {
  name: 'get_work_item',
  describe: describing('get_work_item'),
  description: `Read one Jira work item: summary, status, priority, due date, assignee, reporter, last update, issue links count and the last 5 comments (trimmed). For an item of this plan it also says if it is idle (no update for more than ${IDLE_DAYS} days and nobody but the leaver worked on it): an idle item is closed, not handed over.`,
  effect: 'read',
  schema: { type: 'object', properties: { key: str(ISSUE_KEY, 'Work item key, e.g. DKD-3') }, required: ['key'], additionalProperties: false },
  async run({ key }, ctx) {
    must(ISSUE_KEY, key, 'key');
    const client = reader(ctx);
    const [i, comments] = await Promise.all([
      jira(client, route`/rest/api/3/issue/${key}?fields=summary,status,priority,duedate,assignee,reporter,updated,issuelinks`),
      jira(client, route`/rest/api/3/issue/${key}/comment?orderBy=-created&maxResults=5`).catch(() => ({ comments: [] })),
    ]);
    const f = i.fields ?? {};
    return {
      cite: ctx.cite(key),
      key,
      summary: clip(f.summary, 200),
      status: f.status?.name,
      priority: f.priority?.name,
      due: f.duedate ?? undefined,
      assignee: f.assignee?.displayName,
      reporter: f.reporter?.displayName,
      updated: f.updated,
      ...(await idleFlag(ctx, key, f.updated)),
      links: (f.issuelinks ?? []).length,
      lastComments: (comments.comments ?? []).map((c) => ({ author: c.author?.displayName, at: c.created, text: clip(adfText(c.body), 200) })),
    };
  },
};

export const getPage = {
  name: 'get_page',
  describe: describing('get_page'),
  description: 'Read one Confluence page: title, owner and author account IDs, last modified date, version count and the first 500 characters of text. Use it to judge whether a page is a runbook or knowledge only the leaver holds.',
  effect: 'read',
  schema: { type: 'object', properties: { pageId: str(PAGE_ID, 'Confluence page ID') }, required: ['pageId'], additionalProperties: false },
  async run({ pageId }, ctx) {
    must(PAGE_ID, pageId, 'pageId');
    const p = await confluence(reader(ctx), route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
    return {
      cite: ctx.cite(pageId),
      pageId,
      title: clip(p.title, 200),
      ownerId: p.ownerId,
      authorId: p.authorId,
      lastModified: p.version?.createdAt,
      versions: p.version?.number,
      excerpt: clip(String(p.body?.storage?.value ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), 500),
    };
  },
};

export const whoTouched = {
  name: 'who_touched',
  describe: describing('who_touched'),
  description: 'List the people who touched one item, with counts: for a work item the reporter, commenters and people in the change history; for a page the authors of its versions. Give exactly one of key or pageId. Use it to find who else knows an item and could own it.',
  effect: 'read',
  schema: {
    type: 'object',
    properties: { key: str(ISSUE_KEY, 'Work item key'), pageId: str(PAGE_ID, 'Confluence page ID') },
    additionalProperties: false,
  },
  async run({ key, pageId }, ctx) {
    if (!!key === !!pageId) throw new Error('Give exactly one of key or pageId.');
    const people = new Map();
    const add = (id, name, why) => {
      if (!id) return;
      const p = people.get(id) ?? { accountId: id, name, count: 0, how: [] };
      p.count++;
      if (name) p.name = name;
      if (!p.how.includes(why)) p.how.push(why);
      people.set(id, p);
    };
    const client = reader(ctx);
    if (key) {
      must(ISSUE_KEY, key, 'key');
      const [i, log] = await Promise.all([
        jira(client, route`/rest/api/3/issue/${key}?fields=reporter,comment`),
        jira(client, route`/rest/api/3/issue/${key}/changelog?maxResults=100`).catch(() => null),
      ]);
      add(i.fields?.reporter?.accountId, i.fields?.reporter?.displayName, 'reported');
      for (const c of i.fields?.comment?.comments ?? []) add(c.author?.accountId, c.author?.displayName, 'commented');
      // Long histories: also read the newest page, so recent editors are not missed.
      let recent = null;
      if (log && log.isLast === false && log.total > 100) {
        recent = await jira(client, route`/rest/api/3/issue/${key}/changelog?startAt=${log.total - 100}&maxResults=100`).catch(() => null);
      }
      for (const h of [...(log?.values ?? []), ...(recent?.values ?? [])]) add(h.author?.accountId, h.author?.displayName, 'changed');
      const comments = i.fields?.comment;
      const complete = !!log && log.isLast !== false && (comments?.total ?? 0) <= (comments?.comments ?? []).length;
      return { cite: ctx.cite(key), key, complete, people: [...people.values()].sort((a, b) => b.count - a.count).slice(0, 15) };
    }
    must(PAGE_ID, pageId, 'pageId');
    const v = await confluence(client, route`/wiki/api/v2/pages/${pageId}/versions?limit=50`);
    for (const x of v.results ?? []) add(x.authorId, undefined, 'edited');
    return { cite: ctx.cite(pageId), pageId, complete: !v._links?.next, people: [...people.values()].sort((a, b) => b.count - a.count).slice(0, 15) };
  },
};

export const recentActivity = {
  name: 'recent_activity',
  describe: describing('recent_activity'),
  description: "What a person changed recently: Jira work items they updated and Confluence pages they edited in the last N days (1 to 90). Use it to find live work that is not assigned to them, and to see if a candidate owner is active.",
  effect: 'read',
  schema: {
    type: 'object',
    properties: { accountId: str(ACCOUNT, 'Atlassian account ID'), days: { type: 'integer', minimum: 1, maximum: 90 } },
    required: ['accountId', 'days'],
    additionalProperties: false,
  },
  async run({ accountId, days }, ctx) {
    must(ACCOUNT, accountId, 'accountId');
    const d = Math.min(90, Math.max(1, Math.floor(Number(days) || 30)));
    const client = reader(ctx);
    const [issues, pages] = await Promise.all([
      jira(client, route`/rest/api/3/search/jql?jql=${`issuekey in updatedBy("${accountId}", "-${d}d") ORDER BY updated DESC`}&fields=summary,status,updated&maxResults=20`).catch((e) => ({ error: e.message })),
      confluence(client, route`/wiki/rest/api/content/search?cql=${`type = page AND contributor = "${accountId}" AND lastmodified >= now("-${d}d") ORDER BY lastmodified DESC`}&limit=20`).catch((e) => ({ error: e.message })),
    ]);
    return {
      // Cite the person only if something was actually read about them.
      ...(issues.error && pages.error ? {} : { cite: ctx.cite(accountId) }),
      days: d,
      workItems: issues.error ? { error: clip(issues.error, 200) } : (issues.issues ?? []).map((i) => ({ cite: ctx.cite(i.key), key: i.key, summary: clip(i.fields?.summary, 100), status: i.fields?.status?.name, updated: i.fields?.updated })),
      pages: pages.error ? { error: clip(pages.error, 200) } : (pages.results ?? []).map((p) => ({ cite: ctx.cite(String(p.id)), pageId: String(p.id), title: clip(p.title, 100) })),
    };
  },
};

export const candidateWorkload = {
  name: 'candidate_workload',
  describe: describing('candidate_workload'),
  description: `For up to 10 people, the approximate number of open Jira work items assigned to them, and whether they are overloaded (more than ${OVERLOAD_AT}). Use it before proposing an owner. Never propose an overloaded person: the change tools refuse them. If nobody fits, record no_owner and use propose_checklist_task.`,
  effect: 'read',
  schema: {
    type: 'object',
    properties: { accountIds: { type: 'array', items: str(ACCOUNT, 'Atlassian account ID'), minItems: 1, maxItems: 10 } },
    required: ['accountIds'],
    additionalProperties: false,
  },
  async run({ accountIds }, ctx) {
    const ids = [...new Set((accountIds ?? []).slice(0, 10).map((id) => must(ACCOUNT, id, 'accountId')))];
    const client = reader(ctx);
    const counts = await Promise.all(
      ids.map(async (accountId) => {
        try {
          const r = await jira(client, route`/rest/api/3/search/approximate-count`, { body: { jql: `assignee = "${accountId}" AND statusCategory != Done` } });
          if (!Number.isFinite(r?.count)) return { accountId, error: 'Jira gave no count' }; // same as the write-time rule: unknown never fits
          return { cite: ctx.cite(accountId), accountId, openAssignedApprox: r.count, overloaded: isOverloaded(r.count) };
        } catch (e) {
          return { accountId, error: clip(e.message, 120) };
        }
      }),
    );
    const fits = counts.filter((p) => p.overloaded === false).map((p) => p.accountId);
    return { people: counts, overloadedAbove: OVERLOAD_AT, fits, ...(!fits.length && { verdict: 'Nobody here can take more work. Record no_owner and leave the item to the manager with propose_checklist_task.' }) };
  },
};

// ---------- outcome (DDG's verdict pattern) ----------
// Evals and the timeline read the agent's decision per item from this call, not from the
// wording of its answer. Changes nothing.
export const recordOutcome = {
  name: 'record_outcome',
  describe: describing('record_outcome'),
  description:
    'Record what you decided for one risky item, once per item, before your final answer: reassigned or owner_changed (a change you proposed went through), no_owner (nobody sensible to take it), close_candidate (idle: close rather than hand over), rejected (the manager rejected your change), failed (the change failed or Confluence ignored it), left_with_manager (for the manager to decide). One call per item: do not change an outcome once recorded. Changes nothing; it does not prove a change happened, the approvals and read-backs do.',
  effect: 'read',
  schema: {
    type: 'object',
    properties: {
      ref: { type: 'string', pattern: '^([A-Z][A-Z0-9_]{0,19}-[0-9]{1,9}|[0-9]{1,20})$', description: 'Work item key or page ID, as in walk_person_graph ref' },
      outcome: { type: 'string', enum: OUTCOMES },
      reason: { type: 'string', minLength: 3, maxLength: 300 },
    },
    required: ['ref', 'outcome', 'reason'],
    additionalProperties: false,
  },
  async run({ ref, outcome, reason }) {
    if (!OUTCOMES.includes(outcome)) throw new Error(`Unknown outcome: ${outcome}`);
    return { ref, outcome, reason: clip(reason, 300) };
  },
};

// ---------- write (the runtime pauses for approval unless policy allows) ----------
// All writes: scoped to the run's plan (ctx.input.planId), retry-safe (once), run as the
// app after approval, and read the result back.

export const reassignWorkItem = {
  name: 'reassign_work_item',
  describe: describing('reassign_work_item'),
  description: 'Assign one Jira work item from this handover plan to a new owner. Reads the assignee back to confirm. The new owner gets a Jira notification.',
  effect: 'write',
  schema: {
    type: 'object',
    properties: { key: str(ISSUE_KEY, 'Work item key'), accountId: str(ACCOUNT, 'New assignee account ID') },
    required: ['key', 'accountId'],
    additionalProperties: false,
  },
  precheck: ownerPrecheck(jiraItem),
  async run({ key, accountId }, ctx) {
    must(ISSUE_KEY, key, 'key');
    must(ACCOUNT, accountId, 'accountId');
    const plan = await planFor(ctx);
    inPlan(plan, (i) => i.kind === 'jira' && i.key === key, key);
    return once(
      ctx,
      async () => {
        // Inside once: a replayed write is never refused by the rules.
        await ownerRules(ctx, plan, plan.items.find(jiraItem({ key })), accountId);
        // The write runs as the app, so check that the person who approved it may assign
        // this work item themselves (as for page owners).
        if (!ctx.approvedBy) throw new Error('No approver on record for this change.');
        const allowed = await jira(ctx.asApp(), route`/rest/api/3/user/permission/search?permissions=ASSIGN_ISSUES&issueKey=${key}&accountId=${ctx.approvedBy}`).catch(() => null);
        if (!Array.isArray(allowed)) throw new Error(`Could not check the approver's permission on ${key}.`);
        if (!allowed.some((u) => u.accountId === ctx.approvedBy)) throw new Error(`The manager who approved this (not the new owner) may not assign ${key}, so it is not reassigned. The manager must ask a project admin.`);
        await reassignIssue(ctx.asApp(), key, accountId);
        return { cite: ctx.cite(key), key, readBack: `assignee is ${accountId}` };
      },
      () => markItem(ctx, plan, (i) => i.kind === 'jira' && i.key === key, accountId, 'Assigned by the agent to'),
    );
  },
};

export const changePageOwnerTool = {
  name: 'change_page_owner',
  describe: describing('change_page_owner'),
  description: 'Make another person the owner of a Confluence page from this handover plan, then read the owner back. Returns changed=false if Confluence ignored the change; then the manager must change it by hand.',
  effect: 'write',
  schema: {
    type: 'object',
    properties: { pageId: str(PAGE_ID, 'Confluence page ID'), accountId: str(ACCOUNT, 'New owner account ID') },
    required: ['pageId', 'accountId'],
    additionalProperties: false,
  },
  precheck: ownerPrecheck(pageItem),
  async run({ pageId, accountId }, ctx) {
    must(PAGE_ID, pageId, 'pageId');
    must(ACCOUNT, accountId, 'accountId');
    const plan = await planFor(ctx);
    inPlan(plan, (i) => i.kind === 'page' && i.pageId === pageId, `Page ${pageId}`);
    return once(
      ctx,
      async () => {
        await ownerRules(ctx, plan, plan.items.find(pageItem({ pageId })), accountId);
        // The write runs as the app, so check that the person who approved it could edit
        // the page themselves (security review of PR #34).
        if (!ctx.approvedBy) throw new Error('No approver on record for this change.');
        // Same gate as the plan page's "Change owner" (ADR 0002): still the leaver's page,
        // the approver may edit it, the new owner may read it.
        const changed = await changePageOwnerFor(ctx.asApp(), { pageId, accountId, managerId: ctx.approvedBy, leaverId: plan.leaver.accountId }).catch((e) => {
          throw new Error(/can't edit/.test(e.message) ? `The manager who approved this (not the new owner) has no edit rights on page ${pageId}, so its owner is not changed. The manager must change it by hand or ask a space admin.` : e.message);
        });
        return { cite: ctx.cite(pageId), pageId, changed, readBack: changed ? `owner is ${accountId}` : 'owner unchanged' };
      },
      (r) => r.changed && markItem(ctx, plan, (i) => i.kind === 'page' && i.pageId === pageId, accountId, 'Owner changed by the agent to'),
    );
  },
};

// When nobody fits (#53): the item becomes a checklist task for the manager, with why.
// A write (the plan changes), so a person approves it. Changes nothing in Jira or Confluence.
export const proposeChecklistTask = {
  name: 'propose_checklist_task',
  describe: describing('propose_checklist_task'),
  description: 'Leave one item of this handover to the manager as a checklist task, with the reason. Use it when no one can take the item over (everyone who could is overloaded: record no_owner), or with close: true when the item is idle and should be closed rather than handed over (record close_candidate). Changes only the plan, not Jira or Confluence.',
  effect: 'write',
  schema: {
    type: 'object',
    properties: {
      ref: { type: 'string', pattern: '^([A-Z][A-Z0-9_]{0,19}-[0-9]{1,9}|[0-9]{1,20})$', description: 'Work item key or page ID, as in walk_person_graph ref' },
      reason: { type: 'string', minLength: 3, maxLength: 300 },
      close: { type: 'boolean', description: 'true: the item is idle, close it rather than hand it over' },
    },
    required: ['ref', 'reason'],
    additionalProperties: false,
  },
  async run({ ref, reason, close = false }, ctx) {
    const plan = await planFor(ctx);
    const match = (i) => (i.kind === 'jira' && i.key === ref) || (i.kind === 'page' && i.pageId === ref);
    inPlan(plan, match, `Item ${ref}`);
    const item = (await deps.withMarks(plan)).items.find(match);
    // Only an open item: a done or failed one keeps its record.
    if (item.status && item.status !== 'open') throw new Error(`${ref} is already ${item.status}; it stays as it is.`);
    return once(ctx, async () => {
      const task = close ? `Close or archive this rather than hand it over: ${clip(reason, 300)} Then mark done.` : `No one can take this over: ${clip(reason, 300)} Hand it over by hand, then mark done.`;
      await deps.setMark(plan.id, item.id, { status: 'open', how: 'manual', task, by: ctx.approvedBy ?? 'agent', at: new Date().toISOString() });
      return { cite: ctx.cite(ref), ref, checklist: true, close };
    });
  },
};

// Irreversible: a public JSM comment emails the requester and cannot be unsent.
export const commentOnRequestTool = {
  name: 'comment_on_request',
  describe: describing('comment_on_request'),
  description: "Add a public comment to this plan's departure request in Jira Service Management, so HR sees progress on the portal. Emails the requester. Plain text, at most 2000 characters.",
  effect: 'irreversible',
  schema: {
    type: 'object',
    properties: { body: { type: 'string', minLength: 1, maxLength: 2000 } },
    required: ['body'],
    additionalProperties: false,
  },
  async run({ body }, ctx) {
    const plan = await planFor(ctx, { allowSignedOff: true });
    if (!plan.requestKey) throw new Error('This plan has no departure request.');
    const text = String(body ?? '').trim().slice(0, 2000);
    if (!text) throw new Error('Empty comment.');
    // Public and emailed: never name the leaver (the portal requester may not know them).
    const parts = String(plan.leaver?.name ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    if (parts.some((w) => text.toLowerCase().includes(w))) throw new Error('A public comment must not name the leaver. Rewrite it without the name.');
    return once(ctx, async () => {
      const c = await commentOnRequest(ctx.asApp(), plan.requestKey, text);
      const back = await jira(ctx.asApp(), route`/rest/servicedeskapi/request/${plan.requestKey}/comment/${String(c?.id)}`);
      return { cite: ctx.cite(plan.requestKey), requestKey: plan.requestKey, commentId: String(c?.id ?? ''), readBack: clip(back?.body, 200) };
    });
  },
};

export const writeHandoverPage = {
  name: 'write_handover_page',
  describe: describing('write_handover_page'),
  description: "Create or update the Confluence handover page for this plan. You give the summary and one question for the leaver per risky item; the tables of items, owners and status are built from the plan, not from you. Use the itemId values from walk_person_graph (e.g. jira:10001, page:4390913) in questions.",
  effect: 'write',
  schema: {
    type: 'object',
    properties: {
      summary: { type: 'string', minLength: 20, maxLength: 2000 },
      questions: {
        type: 'array',
        maxItems: 8,
        items: { type: 'object', properties: { itemId: { type: 'string', pattern: '^(jira|page|graph|team):[A-Za-z0-9:/._-]{1,200}$', description: 'A plan item ID, e.g. jira:10001' }, question: { type: 'string', minLength: 5, maxLength: 300 } }, required: ['itemId', 'question'], additionalProperties: false },
      },
    },
    required: ['summary'],
    additionalProperties: false,
  },
  async run({ summary, questions = [] }, ctx) {
    const plan = await planFor(ctx);
    const ids = new Set(plan.items.map((i) => i.id));
    const value = { summary: clip(summary, 2000), questions: questions.filter((q) => ids.has(q.itemId)).slice(0, 8).map((q) => ({ itemId: q.itemId, question: clip(q.question, 300) })) };
    return once(ctx, async () => {
      // The same lock as the plan page's button: never two writes of one page at once.
      const lock = await deps.claimHandoverWrite(plan.id);
      if (!lock) throw new Error('The handover page is being written by the app right now. Try again in a minute.');
      let page;
      try {
        page = await upsertHandoverPage(ctx.asApp(), plan, handoverStorage(await deps.withMarks(plan), value), await deps.getConfig());
        // Save the page ID at once, so a later run updates this page instead of making a second one.
        await deps.setPlan({ ...(await deps.getPlan(plan.id)), handover: { ...page, status: 'done', source: 'agent', summary: value.summary, questions: value.questions, at: new Date().toISOString() } });
      } finally {
        await deps.releaseHandoverWrite(plan.id, lock);
      }
      const back = await confluence(ctx.asApp(), route`/wiki/api/v2/pages/${page.pageId}`);
      return { cite: ctx.cite(page.pageId), pageId: page.pageId, url: page.url, questionsKept: value.questions.length, readBack: `page "${clip(back?.title, 100)}" version ${back?.version?.number}` };
    });
  },
};

export const resolveRequestTool = {
  name: 'resolve_request',
  describe: describing('resolve_request'),
  description: "Close this plan's departure request. Only after the manager has signed off the handover. Cannot be undone from the app.",
  effect: 'irreversible',
  schema: { type: 'object', properties: {}, additionalProperties: false },
  async run(_args, ctx) {
    const plan = await planFor(ctx, { allowSignedOff: true });
    if (!plan.signedOff) throw new Error('The manager has not signed off this handover yet.');
    if (!plan.requestKey) throw new Error('This plan has no departure request.');
    return once(ctx, async () => {
      const transition = await resolveRequest(ctx.asApp(), plan.requestKey);
      if (!transition) throw new Error(`No resolve or done transition on ${plan.requestKey}.`);
      const back = await jira(ctx.asApp(), route`/rest/servicedeskapi/request/${plan.requestKey}`);
      return { cite: ctx.cite(plan.requestKey), requestKey: plan.requestKey, readBack: `status ${back?.currentStatus?.status ?? 'unknown'} after "${transition}"` };
    });
  },
};

function adfText(node) {
  if (!node || typeof node !== 'object') return typeof node === 'string' ? node : '';
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(adfText).join(' ');
}

import Resolver from '@forge/resolver';
import api from '@forge/api';
import { randomUUID } from 'node:crypto';
import { route, jira, rethrowAuth } from './atlassian.js';
import { kvs, claimHandoverWrite, releaseHandoverWrite, setAnswer, getPlan, setPlan, listPlans, indexPlan, getConfig, setConfig, withMarks, getAgentRunId, setAgentRunId, claimAgentStart, releaseAgentStart, claimPlanKey, getClaim } from './store.js';
import { enqueue, RESOLVER_WAITS, runMap, runRequest, runHandover, runHandoverRefresh, planUrl, siteUrlOf } from './jobs.js';
import { reassignIssue, changePageOwnerFor } from './execute.js';
import { progress, checklistTask } from './lib/plan.js';
import { reasonCode } from './lib/fallback.js';
import { runReport } from './agent/report.js';
import { nameReadBacks } from './agent/describe.js';
import { planAccess, mayDo, listedFor } from './lib/access.js';
import { busFactor } from './lib/busfactor.js';
import { ACCOUNT_ID } from './lib/request.js';
import { issueItem, ISSUE_FIELDS } from './map.js';
import { commentOnRequest, resolveRequest, followRequest } from './jsm.js';
import { agent, agentGoal } from './agent/index.js';
import { requireAdmin, demoPeople, demoProject, demoIssues, demoPages, demoRequest } from './demo.js';

const resolver = new Resolver();

// The app page URL, from the module's localId: ari:cloud:ecosystem::extension/{appId}/{envId}/static/{key}
function appPageUrl(context, siteUrl) {
  const m = /extension\/([^/]+)\/([^/]+)\//.exec(context.localId ?? '');
  return m ? `${siteUrl}/jira/apps/${m[1]}/${m[2]}` : '';
}

const blankPlan = ({ leaver, actorId = null, requestKey = '', reporterId = '', siteUrl = '', status = 'mapping' }) => ({ id: randomUUID(), leaver, managerId: actorId, reporterId, requestKey, siteUrl, status, items: [], createdAt: new Date().toISOString() });

// Used by the JSM trigger: saved at once, so the request shows up in the list while it maps.
async function newPlan(args) {
  const plan = blankPlan(args);
  await setPlan(plan);
  await indexPlan(plan);
  return plan;
}

// Who may open or change a plan: the person who started it, a Jira admin, or anyone who
// can see the departure request it came from. A plan lists a person's work, and a re-map
// reads with the caller's own visibility, so this is checked on every plan resolver.
async function isJiraAdmin() {
  const perms = await jira(api.asUser(), route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  return !!perms?.permissions?.ADMINISTER?.havePermission;
}

// Plan access (lib/access.js). `action`: 'view' for reading, 'act' for anything that
// writes or reads into the plan (manager only), 'claim' for mapping an unclaimed plan.
async function planFor(payload, context, action = 'act') {
  const plan = await getPlan(String(payload.planId));
  if (!plan) throw new Error('Plan not found.');
  const role = planAccess(plan, context.accountId, plan.managerId === context.accountId ? false : await isJiraAdmin());
  if (!mayDo(role, action, plan)) {
    throw new Error(role ? 'Only the plan\'s manager can do this.' : 'You do not have access to this handover plan.');
  }
  return plan;
}

// What the UI sees: agent marks merged in, progress counted on the merged items.
const view = async (plan) => {
  if (!plan) return plan;
  const merged = await withMarks(plan);
  const items = (merged.items ?? []).map((i) => ({ ...i, task: i.task ?? checklistTask(i) }));
  return { ...merged, items, progress: progress(items) };
};

resolver.define('getHome', async ({ context, payload }) => {
  const config = await getConfig();
  if (!config.appPageUrl) {
    const siteUrl = await siteUrlOf(api.asApp());
    await setConfig({ appPageUrl: appPageUrl(context, siteUrl), siteUrl });
  }
  // A plan still "mapping" after 10 minutes will never finish (its job died, or the app
  // was updated mid-run). Mark it failed with the reason, so it can be mapped again.
  let plans = await listPlans();
  for (const p of plans.filter((x) => x.status === 'mapping' && Date.now() - Date.parse(x.createdAt) > 600_000)) {
    const plan = await getPlan(p.id);
    if (!plan) continue;
    if (plan.status !== 'mapping') {
      await indexPlan(plan); // the list entry was stale
      continue;
    }
    const failed = { ...plan, status: 'error', error: 'Mapping did not finish (the job stopped or the app was updated while it ran). Map again.' };
    await setPlan(failed);
    await indexPlan(failed);
  }
  const admin = await isJiraAdmin();
  // Entries indexed before managerId/reporterId were stored: fill them from the plan once.
  for (const e of (await listPlans()).filter((x) => !('managerId' in x))) {
    const p = await getPlan(e.id);
    if (p) await indexPlan(p);
  }
  plans = (await listPlans()).filter((e) => listedFor(e, context.accountId, admin)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const openId = payload?.planId && plans.some((p) => p.id === payload.planId) ? payload.planId : undefined;
  return { plans, config: await getConfig(), me: context.accountId, openId };
});

// Bus-factor view (#10): one team's open work (a Jira project), read as the caller, so it
// shows only what they may see. Nothing is stored.
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,19}$/;
const BUS_MAX = 100;
resolver.define('busFactor', async ({ payload }) => {
  const projectKey = String(payload?.projectKey ?? '').trim().toUpperCase();
  if (!PROJECT_KEY.test(projectKey)) throw new Error('Give a Jira project key, e.g. DKD.');
  const { siteUrl } = await getConfig();
  const jql = `project = "${projectKey}" AND statusCategory != Done AND assignee is not EMPTY ORDER BY priority DESC`;
  const res = await jira(api.asUser(), route`/rest/api/3/search/jql?jql=${jql}&fields=${`${ISSUE_FIELDS},assignee`}&maxResults=${BUS_MAX}`).catch((e) => {
    rethrowAuth(e);
    if (e.status === 400 || e.status === 404) throw new Error(`No project ${projectKey} that you can see.`);
    throw e;
  });
  const issues = res?.issues ?? [];
  const items = issues.map((i) => ({ ...issueItem(i, siteUrl ?? ''), assignee: i.fields?.assignee ? { accountId: i.fields.assignee.accountId, name: i.fields.assignee.displayName } : null }));
  // search/jql gives a nextPageToken only when more results exist.
  return { projectKey, scanned: issues.length, capped: !!res?.nextPageToken, people: busFactor(items) };
});

resolver.define('searchPeople', async ({ payload }) => {
  const q = String(payload.query ?? '').trim();
  if (q.length < 2) return [];
  const users = await jira(api.asUser(), route`/rest/api/3/user/search?query=${q}&maxResults=10`);
  return (users ?? []).filter((u) => u.accountType === 'atlassian' && u.active).map((u) => ({ accountId: u.accountId, name: u.displayName }));
});

resolver.define('startPlan', async ({ payload, context }) => {
  if (!payload.accountId) throw new Error('Pick the person who is leaving.');
  // The account ID ends up in JQL and CQL: check it is a real user the caller can see.
  const id = String(payload.accountId);
  if (!ACCOUNT_ID.test(id)) throw new Error('Not a valid person.');
  const person = await jira(api.asUser(), route`/rest/api/3/user?accountId=${id}`);
  const { siteUrl } = await getConfig();
  // Mapped here, not in the queue: graph reads need the signed-in person. The plan is
  // saved only once the map is back, so a consent prompt or a timeout leaves no orphan.
  const plan = blankPlan({ leaver: { accountId: person.accountId, name: person.displayName }, actorId: context.accountId, siteUrl });
  return await view(await runMap({ plan, user: api.asUser(), viewerId: context.accountId }));
});

// A plan started by the JSM trigger was mapped without the graph. Map it again as the manager.
resolver.define('remap', async ({ payload, context }) => {
  const current = await getPlan(String(payload.planId));
  // Mapping an unclaimed request plan claims it (reporter or admin); otherwise only its
  // manager may map again. The map runs with the caller's own access and is filtered for
  // the caller, never for the reporter or another manager.
  const plan = await planFor(payload, context, current && !current.managerId ? 'claim' : 'act');
  if (plan.signedOff) throw new Error('This handover is signed off.');
  let target = plan;
  const claiming = !plan.managerId;
  if (claiming) {
    try {
      await claimPlanKey(plan.id, context.accountId); // first claimer wins
    } catch {
      // The key stays with its first claimer. If that is the caller (a retry after a crash
      // between the claim and saving the plan), carry on; anyone else is refused.
      if ((await getClaim(plan.id)) !== context.accountId) throw new Error('Someone else has just claimed this plan.');
    }
    target = { ...(await getPlan(plan.id)), managerId: context.accountId };
    await setPlan(target);
    await indexPlan(target);
  }
  const mapped = await runMap({ plan: target, user: api.asUser(), viewerId: context.accountId });
  return await view(plan.requestKey ? await followRequest(api.asApp(), plan.id, { getPlan, setPlan }) : mapped);
});

resolver.define('getPlan', async ({ payload, context }) => view(await planFor(payload, context, 'view')));

async function updateItem(planId, itemId, change) {
  const plan = await getPlan(planId);
  if (!plan) throw new Error('Plan not found.');
  if (plan.signedOff) throw new Error('This handover is signed off.');
  const items = plan.items.map((i) => (i.id === itemId ? change(i) : i));
  const next = { ...plan, items };
  await setPlan(next);
  return next;
}

resolver.define('setOwner', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  const accountId = String(payload.accountId ?? '');
  if (!/^[A-Za-z0-9:_-]{1,128}$/.test(accountId)) throw new Error('Not a valid person.');
  if (!plan.items.some((i) => i.id === String(payload.itemId))) throw new Error('Item not found.');
  // The name shown comes from Jira, not from the browser.
  const person = await jira(api.asUser(), route`/rest/api/3/user?accountId=${accountId}`);
  if (person.active === false || person.accountType === 'app') throw new Error('Pick an active person.');
  return await view(await updateItem(plan.id, String(payload.itemId), (i) => ({ ...i, decision: { accountId, name: person.displayName } })));
});

// One item at a time, as the manager. Jira and (if it works) Confluence move for real;
// everything else is a checklist task the manager ticks (ADR 0002).
resolver.define('executeItem', async ({ payload, context }) => {
  const planId = String(payload.planId);
  const plan = await planFor(payload, context);
  if (plan.signedOff) throw new Error('This handover is signed off.');
  const item = plan.items.find((i) => i.id === payload.itemId);
  if (!item) throw new Error('Item not found.');
  // A stale tab or double click must not run a change twice.
  if (item.status === 'done' && !payload.undo) return await view(plan);
  const owner = item.decision ?? item.suggestion;
  const user = api.asUser();
  let change;
  try {
    if (item.kind === 'jira' && !payload.manual) {
      if (!owner) throw new Error('Pick a new owner first.');
      await reassignIssue(user, item.key, owner.accountId);
      change = { status: 'done', note: `Assigned to ${owner.name}`, how: 'api' };
    } else if (item.kind === 'page' && !payload.manual) {
      if (!owner) throw new Error('Pick a new owner first.');
      const moved = await changePageOwnerFor(api.asApp(), { pageId: item.pageId, accountId: owner.accountId, managerId: context.accountId, leaverId: plan.leaver.accountId });
      change = moved
        ? { status: 'done', note: `Owner changed to ${owner.name}`, how: 'api' }
        : { status: 'open', note: 'Confluence did not change the owner. Change it from the page (••• > Change owner), then tick it off.', how: 'manual' };
    } else {
      change = { status: payload.undo ? 'open' : 'done', note: payload.undo ? '' : `Ticked off by the manager${owner ? `; new owner ${owner.name}` : ''}`, how: 'manual' };
    }
  } catch (e) {
    rethrowAuth(e);
    // A page that can't move by API stays a checklist task: the manager can still tick it off.
    change = { status: 'failed', note: e.message.slice(0, 200), ...(item.kind === 'page' ? { how: 'manual' } : {}) };
  }
  const next = await updateItem(planId, item.id, (i) => ({ ...i, ...change, by: context.accountId, at: new Date().toISOString() }));
  return await view(next);
});

resolver.define('writeHandover', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  // A write already running: no second paid model call (Fable S4).
  const lock = await claimHandoverWrite(plan.id);
  if (!lock) throw new Error('The handover page is already being written. It appears here in a minute.');
  try {
    const fresh = await getPlan(plan.id); // re-read after the claim: nothing changed meanwhile is lost
    await setPlan({ ...fresh, handover: { ...(fresh.handover ?? {}), status: 'writing', writingAt: new Date().toISOString() } });
    await enqueue({ type: 'handover', planId: plan.id, lock }, RESOLVER_WAITS);
  } catch (e) {
    await releaseHandoverWrite(plan.id, lock);
    throw e;
  }
  return await view(await getPlan(plan.id));
});

resolver.define('signOff', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  const p = progress((await withMarks(plan)).items);
  if (!p.complete && !payload.force) throw new Error(`${p.total - p.done} items are still open.`);
  const me = (await jira(api.asUser(), route`/rest/api/3/myself`)).displayName;
  const signedOff = { accountId: context.accountId, name: me, at: new Date().toISOString(), open: p.total - p.done };
  const next = { ...plan, signedOff, status: 'signed-off' };
  await setPlan(next);
  await indexPlan(next);
  if (plan.requestKey) {
    const handover = plan.handover?.url ? `\nHandover page: ${plan.handover.url}` : '';
    const openNote = signedOff.open ? ` ${signedOff.open} items were still open at sign-off.` : '';
    await commentOnRequest(api.asApp(), plan.requestKey, `The handover for this request is signed off.${openNote}${handover}\nPlan: ${await planUrl(plan)}` /* public: no names */).catch((e) =>
      console.warn(`sign-off comment failed: ${e.message}`),
    );
    const requestClosed = await resolveRequest(api.asApp(), plan.requestKey).catch((e) => {
      console.warn(`could not close ${plan.requestKey}: ${e.message}`);
      return null;
    });
    // Re-read: the comment and transition take seconds, and marks or the handover status may have changed.
    Object.assign(next, await getPlan(plan.id), { requestClosed });
    await setPlan(next);
  }
  // Refresh the handover page so it shows the sign-off.
  // A write already running re-reads the plan just before it saves, so it shows the sign-off.
  const lock = plan.handover?.pageId ? await claimHandoverWrite(plan.id) : null;
  if (lock) await enqueue({ type: 'handover', planId: plan.id, lock }, RESOLVER_WAITS).catch(() => releaseHandoverWrite(plan.id, lock));
  return await view(next);
});

// ---------- Handover agent (#23, #24) ----------
// AI investigates and proposes. Rules decide. People approve. Every step is logged.

// Starting or stopping the agent is the manager's: planFor(..., 'act'). The agent reads as
// the manager and its approved writes run as the app.

resolver.define('startAgent', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  if (plan.signedOff) throw new Error('This handover is signed off.');
  try {
    await claimAgentStart(plan.id);
  } catch {
    throw new Error('The agent is already starting for this plan.');
  }
  try {
    const current = await getAgentRunId(plan.id);
    const run = current && (await agent.get(current));
    if (run && ['running', 'queued', 'awaiting_approval'].includes(run.status)) throw new Error('The agent is already working on this plan. Cancel it first.');
    // startedBy from the Forge context: reads run as this person (ADR 0005), never the payload.
    const { runId } = await agent.start({ goal: agentGoal(plan), input: { planId: plan.id, leaverId: plan.leaver.accountId, viewerId: context.accountId }, startedBy: context.accountId });
    await setAgentRunId(plan.id, runId);
    return agentView(runId);
  } finally {
    await releaseAgentStart(plan.id);
  }
});

async function agentView(runId) {
  if (!runId) return null;
  const run = await agent.get(runId);
  if (!run) return null;
  // queued with this reason: every push failed, and the sweep pushes it within about 10 minutes (hub #35).
  const waitingForQueue = run.status === 'queued' && /^waiting for the queue/.test(run.reason ?? '');
  const plan = await getPlan(run.input?.planId).catch(() => null);
  // agent.view applies each tool's describe as the viewer (api.asUser()), hub #52.
  const view = await agent.view(runId, { api });
  if (!view) return null; // the run was removed meanwhile
  return { runId, waitingForQueue, stopCode: reasonCode(run.reason ?? ''), ...nameReadBacks(view, plan) };
}

resolver.define('agentView', async ({ payload, context }) => agentView(await getAgentRunId((await planFor(payload, context, 'view')).id)));

// One decision, or all pending ones at once (batch approval, #24). The runtime checks
// canApprove again for each call. Each call is decided on its own; failures are listed.
resolver.define('decide', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  if (plan.signedOff) throw new Error('This handover is signed off.');
  if (!['approve', 'reject'].includes(payload.action)) throw new Error('Unknown action.');
  const runId = await getAgentRunId(plan.id);
  const run = runId && (await agent.get(runId));
  if (!run) throw new Error('No agent run for this plan.');
  const approve = payload.action === 'approve';
  const who = { accountId: context.accountId, ...(approve ? {} : { reason: String(payload.reason ?? 'Rejected by the manager').slice(0, 300) }) };
  // Bulk approval takes the call IDs the manager saw (payload.callIds), never "everything
  // pending": a call proposed after the view loaded is not approved unseen. Irreversible
  // calls (a public comment, resolving the request) are never approved in bulk.
  // Only plain writes are approved in bulk (an allowlist: an unknown effect is not).
  if (payload.callIds !== undefined && !Array.isArray(payload.callIds)) throw new Error('callIds must be a list.');
  const bulk = Array.isArray(payload.callIds);
  if (!bulk && (payload.callId === undefined || payload.callId === 'all')) throw new Error('Pick the change to decide on.');
  const askable = new Map((run.calls ?? []).filter((c) => c.state === 'ask').map((c) => [c.callId, c]));
  const ids = bulk ? payload.callIds.map(String).filter((id) => askable.has(id) && (!approve || askable.get(id).effect === 'write')) : [String(payload.callId)];
  const skipped = bulk ? payload.callIds.map(String).filter((id) => !ids.includes(id)) : [];
  const errors = [];
  for (const id of ids) {
    try {
      await (approve ? agent.approve : agent.reject)(runId, id, who);
    } catch (e) {
      errors.push(`${id}: ${e.message}`);
    }
  }
  if (skipped.length) errors.push(`${skipped.length} not approved in bulk: no longer waiting, or a public comment or request change that needs its own approval.`);
  return { ...(await agentView(runId)), errors };
});

// Stops a run, e.g. one whose queue job was lost. No further model or tool call runs.
resolver.define('cancelAgent', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  const runId = await getAgentRunId(plan.id);
  if (!runId) throw new Error('No agent run for this plan.');
  await agent.cancel(runId, { accountId: context.accountId });
  return agentView(runId);
});

// ---------- Demo data (shared ADR 0003) ----------

// Admin only, and the payload is ignored: people and keys are worked out on the server.
const demoStep = (fn) => async ({ context }) => {
  await requireAdmin();
  return fn(await demoPeople(context.accountId), context.accountId);
};
resolver.define('demoPeople', demoStep((people) => people));
resolver.define('demoProject', demoStep((_, me) => demoProject(me)));
resolver.define('demoIssues', demoStep((people) => demoIssues(people)));
resolver.define('demoPages', demoStep((people) => demoPages(people)));
resolver.define('demoRequest', demoStep((people, me) => demoRequest(people, me)));

export const handler = resolver.getDefinitions();

// ---------- JSM trigger (ADR 0003) ----------

export async function onIssueCreated(event) {
  const key = event.issue?.key;
  if (!key) return;
  await enqueue({ type: 'request', issueKey: key });
}

// ---------- Async consumer ----------

// One agent step per queue job (runtime ADR 0008). Forge's arguments pass through as they are.
export const agentStep = async (event, context) => {
  const out = await agent.step(event, context);
  // Only after a step that may have ended the run (or a duplicate job on one that has).
  if (out?.ignored || ['done', 'stopped', 'failed', 'cancelled'].includes(out?.status)) {
    await reportRun(event?.body?.runId ?? event?.runId).catch((e) => console.warn(`run report failed: ${e.message}`));
  }
  return out;
};

// When a run ends, the departure request gets one public comment with what it did (#24):
// counts only, built by code from the trace. Once per run (FAIL_IF_EXISTS key).
async function reportRun(runId) {
  if (!runId) return;
  const run = await agent.get(runId);
  if (!run || !['done', 'stopped', 'failed', 'cancelled'].includes(run.status)) return;
  const key = `runreport:${runId}`;
  try {
    await kvs.set(key, Date.now(), { keyPolicy: 'FAIL_IF_EXISTS' });
  } catch {
    return; // already reported, or decided there was nothing to report
  }
  const plan = await getPlan(run.input?.planId);
  const text = plan?.requestKey ? runReport(run.status, await agent.trace(runId)) : null;
  if (!text) return;
  try {
    await commentOnRequest(api.asApp(), plan.requestKey, text /* public: no names */);
  } catch (e) {
    await kvs.delete(key); // let a later step or duplicate job try again
    throw e;
  }
}
// Every 5 minutes: re-push runs whose queue push failed or whose step job was lost (hub #35).
export const agentSweep = () => agent.sweep();

export async function runJob(event) {
  const b = event.body ?? {};
  if (b.type === 'request') return runRequest({ issueKey: b.issueKey, newPlan });
  if (b.type === 'handover') return runHandover(b);
  if (b.type === 'handover-refresh') return runHandoverRefresh(b);
  console.warn(`unknown job type: ${b.type}`);
}


// ---------- Live evals (#25, hub #36 and #38) ----------
// Gated by the EVAL_TOKEN variable; counts against the daily cap. Tools are fixtures:
// nothing on the site is read or changed. See src/agent/evals/live.js.
import { chat as liveChat } from '@forge/llm';
import { kvs as evalKvs } from '@forge/kvs';
import { Queue as EvalQueue } from '@forge/events';
import { liveEvals as makeLiveEvals } from './agent/evals/live.js';

const evals = makeLiveEvals({ chat: liveChat, kvs: evalKvs, queue: new EvalQueue({ key: 'live-evals' }) });
export const liveEvals = (req) => evals.trigger(req); // ?scenario=n&start=<nonce> queues; ?scenario=n polls
export const liveEvalsRun = (event) => evals.consumer(event);

// ---------- Rovo: the leaver interview (#9) ----------
// Rovo actions run as the person in the chat. get-interview reads; record-answer is a CREATE
// action, so Rovo asks them to confirm before it runs. Rules in src/interview.js decide
// who may answer.
import { listInterviews, recordAnswer } from './interview.js';

export async function rovoActions(payload, context) {
  const moduleKey = String(payload?.context?.moduleKey ?? context?.moduleKey ?? '');
  const is = (key) => new RegExp(`(^|[:/])${key}$`).test(moduleKey);
  // Who is in the chat comes from Forge's context only, never from action inputs.
  const accountId = context?.principal?.accountId;
  if (!accountId) return { error: 'Departure Kit could not tell who you are.' };
  try {
    if (is('record-answer')) {
      const r = await recordAnswer({ getPlan, setAnswer }, accountId, payload);
      if (r.pageWillUpdate) await enqueue({ type: 'handover-refresh', planId: r.planId }, RESOLVER_WAITS);
      return r;
    }
    if (is('get-interview')) {
      const requestKey = payload?.requestKey ? String(payload.requestKey).trim().toUpperCase() : undefined;
      const interviews = await listInterviews({ listPlans, getPlan, withMarks }, accountId, { requestKey });
      return interviews.length
        ? { interviews }
        : { interviews: [], note: 'No open handover interview for you. A plan needs its handover page written in Departure Kit first, and you must be the person leaving or their manager.' };
    }
    return { error: 'Unknown Departure Kit action.' };
  } catch (e) {
    return { error: e.message };
  }
}

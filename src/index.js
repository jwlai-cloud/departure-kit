import Resolver from '@forge/resolver';
import api from '@forge/api';
import { randomUUID } from 'node:crypto';
import { route, jira, rethrowAuth } from './atlassian.js';
import { getPlan, setPlan, listPlans, indexPlan, getConfig, setConfig, withMarks, getAgentRunId, setAgentRunId, claimAgentStart, releaseAgentStart, claimPlanKey, getClaim } from './store.js';
import { enqueue, runMap, runRequest, runHandover, planUrl, siteUrlOf } from './jobs.js';
import { reassignIssue, changePageOwner } from './execute.js';
import { progress } from './lib/plan.js';
import { planAccess, mayDo, listedFor } from './lib/access.js';
import { commentOnRequest, resolveRequest, startRequest } from './jsm.js';
import { agent, agentGoal } from './agent/index.js';
import { timelineRows } from '@codegeist/agent';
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
  return { ...merged, progress: progress(merged.items ?? []) };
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
  if (!/^[A-Za-z0-9:_-]{1,128}$/.test(id)) throw new Error('Not a valid person.');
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
  const follow = plan.requestKey && mapped.status === 'ready' && (claiming || !mapped.requestStatus);
  return await view(follow ? await markRequestStarted(mapped, { comment: claiming }) : mapped);
});

// The request follows the plan (#7): in progress once claimed and mapped. A later map
// retries the move if it failed, without a second comment. Public: no names.
async function markRequestStarted(plan, { comment }) {
  const text = `Handover planning has started: ${plan.items.length} items to hand over. This request is resolved when the manager signs off.`;
  if (comment) await commentOnRequest(api.asApp(), plan.requestKey, text).catch((e) => console.warn(`could not comment on ${plan.requestKey}: ${e.message}`));
  const moved = await startRequest(api.asApp(), plan.requestKey).catch((e) => console.warn(`could not move ${plan.requestKey}: ${e.message}`));
  const next = { ...((await getPlan(plan.id)) ?? plan), requestStatus: moved ?? null };
  await setPlan(next);
  return next;
}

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
  const owner = item.decision ?? item.suggestion;
  const user = api.asUser();
  let change;
  try {
    if (item.kind === 'jira') {
      if (!owner) throw new Error('Pick a new owner first.');
      await reassignIssue(user, item.key, owner.accountId);
      change = { status: 'done', note: `Assigned to ${owner.name}`, how: 'api' };
    } else if (item.kind === 'page' && !payload.manual) {
      if (!owner) throw new Error('Pick a new owner first.');
      const moved = await changePageOwner(user, item.pageId, owner.accountId);
      await setConfig({ pageOwnerWorks: moved });
      change = moved
        ? { status: 'done', note: `Owner changed to ${owner.name}`, how: 'api' }
        : { status: 'open', note: 'Confluence did not change the owner. Change it from the page (••• > Change owner), then tick it off.', how: 'manual' };
    } else {
      change = { status: payload.undo ? 'open' : 'done', note: payload.undo ? '' : `Ticked off by the manager${owner ? `; new owner ${owner.name}` : ''}`, how: 'manual' };
    }
  } catch (e) {
    rethrowAuth(e);
    change = { status: 'failed', note: e.message.slice(0, 200) };
  }
  const next = await updateItem(planId, item.id, (i) => ({ ...i, ...change, by: context.accountId, at: new Date().toISOString() }));
  return await view(next);
});

resolver.define('writeHandover', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  await setPlan({ ...plan, handover: { ...(plan.handover ?? {}), status: 'writing' } });
  await enqueue({ type: 'handover', planId: plan.id });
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
    next.requestClosed = await resolveRequest(api.asApp(), plan.requestKey).catch((e) => {
      console.warn(`could not close ${plan.requestKey}: ${e.message}`);
      return null;
    });
    await setPlan(next);
  }
  // Refresh the handover page so it shows the sign-off.
  if (plan.handover?.pageId) await enqueue({ type: 'handover', planId: plan.id });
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
  return { runId, ...timelineRows(run, await agent.trace(runId)) };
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
  const pending = (run.calls ?? []).filter((c) => c.state === 'ask').map((c) => c.callId);
  const ids = payload.callId === 'all' ? pending : [String(payload.callId)];
  const errors = [];
  for (const id of ids) {
    try {
      await (approve ? agent.approve : agent.reject)(runId, id, who);
    } catch (e) {
      errors.push(`${id}: ${e.message}`);
    }
  }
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
export const agentStep = (event, context) => agent.step(event, context);

export async function runJob(event) {
  const b = event.body ?? {};
  if (b.type === 'request') return runRequest({ issueKey: b.issueKey, newPlan });
  if (b.type === 'handover') return runHandover(b);
  console.warn(`unknown job type: ${b.type}`);
}


// ---------- Live evals (#25) ----------
// One golden scenario per request against the real model. Tools are fixtures: nothing on
// the site is read or changed. Gated by the EVAL_TOKEN variable; counts against the daily cap.
// Answers with a fixed output only (static web trigger); details go to logs and KVS.
import { runScenario } from '@codegeist/agent/evals.js';
import { chat as liveChat } from '@forge/llm';
import { kvs as evalKvs } from '@forge/kvs';
import { scenarios as goldenScenarios } from './agent/evals/scenarios.js';
import { handoverAgent } from './agent/handover.js';
import { extraFailures } from './agent/evals/checks.js';

export const liveEvals = async (req) => {
  const token = process.env.EVAL_TOKEN;
  const n = Number(req.queryParameters?.scenario?.[0]);
  const s = Number.isInteger(n) ? goldenScenarios[n] : undefined;
  if (!token || req.headers?.['x-eval-token']?.[0] !== token || !s) return { outputKey: 'end' };
  const res = await runScenario(handoverAgent, s, { chat: liveChat, capKvs: evalKvs });
  const { name, recording, run } = res;
  const failures = [...res.failures, ...extraFailures(s.expect, run, recording)]; // this app's checks
  const pass = res.pass && failures.length === res.failures.length;
  const { summary, claims, dropped } = run.answer ?? {};
  console.log(JSON.stringify({ eval: name, pass, failures, modelCalls: run.modelCalls, usage: run.usage, costUsd: run.costUsd, ...(!pass && { answer: { summary, claims, dropped } }) }));
  try {
    await evalKvs.set(`evals:last:${n}`, { name, pass, failures, answer: run.answer, recording });
  } catch (e) {
    console.log(JSON.stringify({ eval: name, recordingNotSaved: e.message }));
  }
  return { outputKey: pass ? 'pass' : 'fail' };
};

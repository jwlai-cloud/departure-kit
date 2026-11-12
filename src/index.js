import Resolver from '@forge/resolver';
import api from '@forge/api';
import { randomUUID } from 'node:crypto';
import { route, jira, rethrowAuth } from './atlassian.js';
import { getPlan, setPlan, listPlans, indexPlan, getConfig, setConfig } from './store.js';
import { enqueue, runMap, runRequest, runHandover, planUrl, siteUrlOf } from './jobs.js';
import { reassignIssue, changePageOwner } from './execute.js';
import { progress } from './lib/plan.js';
import { commentOnRequest, resolveRequest } from './jsm.js';
import { agent, agentGoal } from './agent/index.js';
import { timelineRows } from '@codegeist/agent';
import { requireAdmin, demoPeople, demoProject, demoIssues, demoPages, demoRequest } from './demo.js';

const resolver = new Resolver();

// The app page URL, from the module's localId: ari:cloud:ecosystem::extension/{appId}/{envId}/static/{key}
function appPageUrl(context, siteUrl) {
  const m = /extension\/([^/]+)\/([^/]+)\//.exec(context.localId ?? '');
  return m ? `${siteUrl}/jira/apps/${m[1]}/${m[2]}` : '';
}

const blankPlan = ({ leaver, actorId, requestKey = '', siteUrl = '' }) => ({ id: randomUUID(), leaver, managerId: actorId, requestKey, siteUrl, status: 'mapping', items: [], createdAt: new Date().toISOString() });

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
async function planFor(payload, context) {
  const plan = await getPlan(String(payload.planId));
  if (!plan) throw new Error('Plan not found.');
  if (plan.managerId === context.accountId) return plan;
  const perms = await jira(api.asUser(), route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (perms?.permissions?.ADMINISTER?.havePermission) return plan;
  if (plan.requestKey) {
    try {
      await jira(api.asUser(), route`/rest/api/3/issue/${plan.requestKey}?fields=summary`);
      return plan;
    } catch (e) {
      rethrowAuth(e);
    }
  }
  throw new Error('You do not have access to this handover plan.');
}

const view = (plan) => plan && { ...plan, progress: progress(plan.items ?? []) };

resolver.define('getHome', async ({ context, payload }) => {
  const config = await getConfig();
  if (!config.appPageUrl) {
    const siteUrl = await siteUrlOf(api.asApp());
    await setConfig({ appPageUrl: appPageUrl(context, siteUrl), siteUrl });
  }
  const plans = await listPlans();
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
  return view(await runMap({ plan, user: api.asUser() }));
});

// A plan started by the JSM trigger was mapped without the graph. Map it again as the manager.
resolver.define('remap', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  if (plan.signedOff) throw new Error('This handover is signed off.');
  return view(await runMap({ plan, user: api.asUser() }));
});

resolver.define('getPlan', async ({ payload, context }) => view(await planFor(payload, context)));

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
  await planFor(payload, context);
  return view(await updateItem(String(payload.planId), String(payload.itemId), (i) => ({ ...i, decision: { accountId: String(payload.accountId), name: String(payload.name ?? '') } })));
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
  return view(next);
});

resolver.define('writeHandover', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  await setPlan({ ...plan, handover: { ...(plan.handover ?? {}), status: 'writing' } });
  await enqueue({ type: 'handover', planId: plan.id });
  return view(await getPlan(plan.id));
});

resolver.define('signOff', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  const p = progress(plan.items);
  if (!p.complete && !payload.force) throw new Error(`${p.total - p.done} items are still open.`);
  const me = (await jira(api.asUser(), route`/rest/api/3/myself`)).displayName;
  const signedOff = { accountId: context.accountId, name: me, at: new Date().toISOString(), open: p.total - p.done };
  const next = { ...plan, signedOff, status: 'signed-off' };
  await setPlan(next);
  await indexPlan(next);
  if (plan.requestKey) {
    const handover = plan.handover?.url ? `\nHandover page: ${plan.handover.url}` : '';
    const openNote = signedOff.open ? ` ${signedOff.open} items were still open at sign-off.` : '';
    await commentOnRequest(api.asApp(), plan.requestKey, `${me} signed off the handover for ${plan.leaver.name}.${openNote}${handover}\nPlan: ${await planUrl(plan)}`).catch((e) =>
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
  return view(next);
});

// ---------- Handover agent (#23, #24) ----------
// AI investigates and proposes. Rules decide. People approve. Every step is logged.

resolver.define('startAgent', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  if (plan.signedOff) throw new Error('This handover is signed off.');
  if (plan.agentRunId) {
    const run = await agent.get(plan.agentRunId);
    if (run && ['running', 'queued', 'awaiting_approval'].includes(run.status)) throw new Error('The agent is already working on this plan.');
  }
  // startedBy from the Forge context: reads run as this person (ADR 0005), never the payload.
  const { runId } = await agent.start({ goal: agentGoal(plan), input: { planId: plan.id, leaverId: plan.leaver.accountId }, startedBy: context.accountId });
  await setPlan({ ...(await getPlan(plan.id)), agentRunId: runId });
  return agentView(runId);
});

async function agentView(runId) {
  if (!runId) return null;
  return { runId, ...timelineRows(await agent.get(runId), await agent.trace(runId)) };
}

resolver.define('agentView', async ({ payload, context }) => agentView((await planFor(payload, context)).agentRunId));

// One decision, or all pending ones at once (batch approval, #24). The runtime checks
// canApprove again for each call.
resolver.define('decide', async ({ payload, context }) => {
  const plan = await planFor(payload, context);
  if (!plan.agentRunId) throw new Error('No agent run for this plan.');
  const approve = payload.action === 'approve';
  const who = { accountId: context.accountId, ...(approve ? {} : { reason: String(payload.reason ?? 'Rejected by the manager').slice(0, 300) }) };
  const pending = (await agent.get(plan.agentRunId)).calls.filter((c) => c.state === 'ask');
  const ids = payload.callId === 'all' ? pending.map((c) => c.callId) : [String(payload.callId)];
  for (const id of ids) await (approve ? agent.approve : agent.reject)(plan.agentRunId, id, who);
  return agentView(plan.agentRunId);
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
resolver.define('demoRequest', demoStep((people) => demoRequest(people)));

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


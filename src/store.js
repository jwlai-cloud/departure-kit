// All Departure Kit state lives on the Jira side of the install (UI, trigger and
// consumer are Jira modules). Forge storage is split per product (DDG ADR 0005), so
// nothing here is read from the Confluence side.
import { kvs } from '@forge/kvs';
import { randomUUID } from 'node:crypto';

export { kvs };
export const getPlan = (id) => kvs.get(`plan:${id}`);
export const setPlan = (plan) => kvs.set(`plan:${plan.id}`, plan);

// ponytail: one key holds the list of plans (newest first, 50 max). Move to a Custom
// Entity with an index if a site runs more than 50 handovers.
export async function listPlans() {
  return (await kvs.get('plans')) ?? [];
}
export async function indexPlan(plan) {
  const entry = { id: plan.id, leaverName: plan.leaver.name, requestKey: plan.requestKey ?? '', createdAt: plan.createdAt, status: plan.status, managerId: plan.managerId ?? null, reporterId: plan.reporterId ?? '', leaverId: plan.leaver?.accountId ?? null };
  const list = (await listPlans()).filter((p) => p.id !== plan.id);
  await kvs.set('plans', [entry, ...list].slice(0, 50));
}

// Agent results live in their own keys, never inside the plan record: the plan is
// read-modify-written by the manager's clicks, and a shared blob would lose one side's
// write. One key per item mark, per write result and per plan's agent run.
// Forge storage keys allow only [a-zA-Z0-9:._\s-#]. Item IDs from the Teamwork Graph are
// ARIs with '/' (graph:ari:cloud:...:goal/<id>), so each disallowed character (and '#',
// the escape mark) becomes '#' plus its hex code. Jira and page IDs are unchanged.
export const keyPart = (s) => String(s).replace(/[^a-zA-Z0-9:._-]/g, (c) => `#${c.codePointAt(0).toString(16)}`);
export const getMark = (planId, itemId) => kvs.get(`mark:${planId}:${keyPart(itemId)}`);
export const setMark = (planId, itemId, mark) => kvs.set(`mark:${planId}:${keyPart(itemId)}`, mark);
export const getWrite = (key) => kvs.get(`agentwrite:${keyPart(key)}`);
export const setWrite = (key, result) => kvs.set(`agentwrite:${keyPart(key)}`, result);
export const getAgentRunId = (planId) => kvs.get(`agentrun:${planId}`);
export const setAgentRunId = (planId, runId) => kvs.set(`agentrun:${planId}`, runId);
// One start per plan at a time. Throws if another start holds the claim.
export const claimAgentStart = (planId) => kvs.set(`agentstart:${planId}`, Date.now(), { keyPolicy: 'FAIL_IF_EXISTS' });
// First claimer of a request-started plan wins; a second gets an error (FAIL_IF_EXISTS).
export const claimPlanKey = (planId, accountId) => kvs.set(`claim:${planId}`, accountId, { keyPolicy: 'FAIL_IF_EXISTS' });
export const getClaim = (planId) => kvs.get(`claim:${planId}`);
// One plan per request: a queue push retried after it really landed must not make a second.
// One handover page write per plan at a time (Fable S4): each write is a paid model call.
// The lock holds a token; FAIL_IF_EXISTS makes the claim atomic, and its TTL (longer than a
// job may run) is the only expiry, so a dead job frees it by itself.
export const HANDOVER_LOCK_MINUTES = 15;
const lockKey = (planId) => `handoverlock:${planId}`;
// -> the token if this caller holds the lock now, else null.
export async function claimHandoverWrite(planId, token = randomUUID()) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await kvs.set(lockKey(planId), token, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: HANDOVER_LOCK_MINUTES, unit: 'MINUTES' } });
      return token;
    } catch {
      // Held, unless it expired between the refused set and now: then try once more.
      if ((await kvs.get(lockKey(planId))) !== undefined) return null;
    }
  }
  return null;
}
// Frees the lock only for its holder: a job whose lock expired must not free a newer one.
export async function releaseHandoverWrite(planId, token) {
  if (token && (await kvs.get(lockKey(planId))) === token) await kvs.delete(lockKey(planId));
}
export const claimRequest = (issueKey) => kvs.set(`request:${issueKey}`, Date.now(), { keyPolicy: 'FAIL_IF_EXISTS' }).then(() => true, () => false);
export const releaseAgentStart = (planId) => kvs.delete(`agentstart:${planId}`);

// The plan as people see it: agent marks applied to items the manager has not handled.
export async function withMarks(plan) {
  if (!plan) return plan;
  const marks = await Promise.all((plan.items ?? []).map((i) => getMark(plan.id, i.id)));
  const asked = (plan.handover?.questions ?? []).map((q) => q.itemId);
  const answers = Object.fromEntries((await Promise.all(asked.map(async (id) => [id, await getAnswer(plan.id, id)]))).filter(([, a]) => a));
  return { ...plan, answers, items: plan.items.map((i, n) => (marks[n] && i.status !== 'done' ? { ...i, ...marks[n] } : i)) };
}

// The leaver's interview answers (#9), one key per question: the Rovo interview writes
// them while the manager may be changing the plan.
export const getAnswer = (planId, itemId) => kvs.get(`answer:${planId}:${keyPart(itemId)}`);
export const setAnswer = (planId, itemId, answer) => kvs.set(`answer:${planId}:${keyPart(itemId)}`, answer);

export const getConfig = async () => (await kvs.get('config')) ?? {};
export const setConfig = async (patch) => kvs.set('config', { ...(await getConfig()), ...patch });

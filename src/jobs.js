// Jobs that can take longer than the 25 s resolver limit run in the async consumer
// (DDG ADR 0004). The consumer has no user context, so it acts as the person who
// started the job with asUser(accountId): Teamwork Graph reads are user-only, and
// results must respect that person's permissions (ADR 0001).
import api from '@forge/api';
import { chat } from '@forge/llm';
import { Queue } from '@forge/events';
import { createLlm, MODELS } from '@codegeist/llm';
import { route, jira, rethrowAuth } from './atlassian.js';
import { upsertHandoverPage } from './execute.js';
import { kvs, getPlan, setPlan, indexPlan, getConfig } from './store.js';
import { mapPerson } from './map.js';
import { rank, suggest } from './lib/plan.js';
import { HANDOVER_SYSTEM, handoverUser, validateHandover, fallbackHandover, handoverStorage } from './lib/handover.js';
import { leaverFromRequest, DEPARTURE_REQUEST_TYPE } from './lib/request.js';
import { getRequest, commentOnRequest } from './jsm.js';

const llm = createLlm({ chat, store: kvs, dailyCap: 50 });
const queue = new Queue({ key: 'dk-jobs' });
export const enqueue = (body) => queue.push({ body });

export const siteUrlOf = async (client) => {
  const info = await jira(client, route`/rest/api/3/serverInfo`);
  return String(info.baseUrl ?? '').replace(/\/$/, '');
};

// Build the map, rank it and suggest owners.
// `user` is the client the reads run as. Teamwork Graph reads work only with the
// signed-in person (api.asUser() in a resolver). The queue consumer has no user, and
// asUser(accountId) there fails with NO_IMPERSONATION_SCOPES_DEFINED (ADR 0004), so the
// JSM trigger path passes the app client: REST only, and the manager re-maps with the
// graph when they open the plan.
export async function runMap({ planId, user, withGraph }) {
  const plan = await getPlan(planId);
  const app = api.asApp();
  try {
    const siteUrl = plan.siteUrl || (await siteUrlOf(app));
    const { items, teammates, sources } = await mapPerson({ user, app, accountId: plan.leaver.accountId, siteUrl });
    const ranked = suggest(rank(items, plan.leaver.accountId), plan.leaver.accountId, teammates);
    // A re-map keeps what the manager already did to an item.
    const before = new Map((plan.items ?? []).map((i) => [i.id, i]));
    const keep = ({ status, decision, note, how, by, at } = {}) => ({ status: status ?? 'open', ...(decision ? { decision } : {}), ...(note ? { note, how, by, at } : {}) });
    const next = { ...plan, siteUrl, status: 'ready', sources, teammates, graphRead: !!withGraph, items: ranked.map((i) => ({ ...i, ...keep(before.get(i.id)) })), mappedAt: new Date().toISOString() };
    await setPlan(next);
    await indexPlan(next);
    console.log(`map ${planId}: ${ranked.length} items (${JSON.stringify(sources)})`);
    if (next.requestKey && !plan.mappedAt) await postPlanLink(next);
  } catch (e) {
    rethrowAuth(e);
    console.error(`map ${planId} failed: ${e.message}`);
    const failed = { ...plan, status: 'error', error: `Could not map this person's work: ${e.message.slice(0, 300)}` };
    await setPlan(failed);
    await indexPlan(failed); // so the list does not show it as mapping forever
  }
}

export const planUrl = async (plan) => {
  const { appPageUrl } = await getConfig();
  return appPageUrl ? `${appPageUrl}?plan=${plan.id}` : `${plan.siteUrl}/jira/apps`;
};

async function postPlanLink(plan) {
  const only = plan.items.filter((i) => i.risk.onlyYou).length;
  const high = plan.items.filter((i) => i.risk.level === 'high').length;
  await commentOnRequest(
    api.asApp(),
    plan.requestKey,
    `Departure Kit mapped ${plan.leaver.name}'s work: ${plan.items.length} items, ${high} high risk, ${only} with no other contributor.\nOpen the handover plan: ${await planUrl(plan)}`,
  ).catch((e) => console.warn(`could not comment on ${plan.requestKey}: ${e.message}`));
}

// The JSM trigger lands here: check the request type, find the leaver, start a plan.
export async function runRequest({ issueKey, newPlan }) {
  const app = api.asApp();
  const req = await getRequest(app, issueKey);
  const { requestTypeId } = await getConfig();
  if (!req || !(req.requestTypeName === DEPARTURE_REQUEST_TYPE || (requestTypeId && req.requestTypeId === requestTypeId))) return;
  const who = leaverFromRequest(req);
  let leaver = who?.accountId ? who : null;
  if (!leaver && who?.name) {
    const found = await jira(app, route`/rest/api/3/user/search?query=${who.name}&maxResults=5`);
    const person = (found ?? []).find((u) => u.accountType === 'atlassian' && u.active);
    if (person) leaver = { accountId: person.accountId, name: person.displayName };
  }
  if (!leaver) {
    await commentOnRequest(app, issueKey, 'Departure Kit could not tell who is leaving. Add "Leaver: <full name>" to the description, then raise the request again.').catch(() => {});
    return;
  }
  // No user here, so this first map is Jira and Confluence search as the app.
  const plan = await newPlan({ leaver, actorId: req.reporterId, requestKey: issueKey });
  await runMap({ planId: plan.id, user: app, withGraph: false });
}

export async function runHandover({ planId }) {
  const plan = await getPlan(planId);
  const { value, source, reason } = await llm({
    model: MODELS.long,
    system: HANDOVER_SYSTEM,
    user: handoverUser(plan),
    validate: (v) => validateHandover(v, plan),
    fallback: () => fallbackHandover(plan),
    timeoutMs: 240_000,
  });
  console.log(`handover ${planId}: ${source}${reason ? ` (${reason})` : ''}`);
  // The model call needs the queue (it can take minutes), and the queue has no user, so
  // the page is written by the app. The page says who asked for it.
  try {
    const { spaceId } = await getConfig();
    const page = await upsertHandoverPage(api.asApp(), plan, handoverStorage(plan, value), spaceId);
    await setPlan({ ...(await getPlan(planId)), handover: { ...page, status: 'done', source, summary: value.summary, questions: value.questions, at: new Date().toISOString() } });
  } catch (e) {
    console.error(`handover page failed: ${e.message}`);
    await setPlan({ ...(await getPlan(planId)), handover: { ...(plan.handover ?? {}), status: 'error', error: e.message.slice(0, 300) } });
  }
}

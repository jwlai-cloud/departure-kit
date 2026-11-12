// Jobs that can take longer than the 25 s resolver limit run in the async consumer
// (DDG ADR 0004). The consumer has no user, and cannot act as one (ADR 0004 here), so
// it works as the app: the first map of a JSM request, and the handover page.
import api from '@forge/api';
import { chat } from '@forge/llm';
import { Queue } from '@forge/events';
import { createLlm, MODELS } from '@codegeist/llm';
import { route, jira, rethrowAuth, readerFor, isUserAuthError } from './atlassian.js';
import { upsertHandoverPage } from './execute.js';
import { kvs, getPlan, setPlan, indexPlan, getConfig } from './store.js';
import { mapPerson } from './map.js';
import { rank, suggest, mergeRemap } from './lib/plan.js';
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

// Build the map, rank it and suggest owners. Returns the saved plan.
// `user` is the client the reads run as. Teamwork Graph reads work only with the
// signed-in person (api.asUser() in a resolver). The queue consumer has no user, and
// asUser(accountId) there fails with NO_IMPERSONATION_SCOPES_DEFINED (ADR 0004), so the
// JSM trigger path passes the app client: REST only, and the manager re-maps with the
// graph when they open the plan.
// `plan` may be unsaved (a new plan): nothing is stored if the consent error is thrown.
export const runMap = (args) => runMapImpl(args, false);
// Same, but a user-auth failure is thrown to the caller (to retry as the app) instead of saved.
const runMapStrict = (args) => runMapImpl(args, true);

async function runMapImpl({ plan, user }, strict) {
  const app = api.asApp();
  let mapped;
  try {
    const siteUrl = plan.siteUrl || (await siteUrlOf(app));
    const { items, teammates, sources, graphOk } = await mapPerson({ user, app, accountId: plan.leaver.accountId, siteUrl });
    mapped = { siteUrl, sources, teammates, graphRead: graphOk, ranked: suggest(rank(items, plan.leaver.accountId), plan.leaver.accountId, teammates) };
  } catch (e) {
    rethrowAuth(e);
    if (strict && isUserAuthError(e)) throw e;
    console.error(`map ${plan.id} failed: ${e.message}`);
    const failed = { ...((await getPlan(plan.id)) ?? plan), status: 'error', error: `Could not map this person's work: ${e.message.slice(0, 300)}` };
    await setPlan(failed);
    await indexPlan(failed); // so the list does not show it as mapping forever
    return failed;
  }
  // The map takes seconds. Merge onto the plan as it is NOW, so an owner picked, an item
  // executed or a sign-off made meanwhile is not overwritten.
  const fresh = (await getPlan(plan.id)) ?? plan;
  if (fresh.signedOff) return fresh;
  const { error: _cleared, ranked: _r, ...rest } = fresh;
  const { ranked, ...meta } = mapped;
  const next = { ...rest, ...meta, status: 'ready', items: mergeRemap(fresh.items, ranked), mappedAt: new Date().toISOString() };
  await setPlan(next);
  await indexPlan(next);
  console.log(`map ${plan.id}: ${ranked.length} items (${JSON.stringify(mapped.sources)})`);
  if (next.requestKey && !fresh.mappedAt) await postPlanLink(next);
  return next;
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
  // Read as the person who raised the request (impersonation, ADR 0005), so the plan
  // respects what they may see and includes the Teamwork Graph. If Forge will not act as
  // them (they never opened the app, or impersonation is off), map from search as the app.
  const plan = await newPlan({ leaver, actorId: req.reporterId, requestKey: issueKey });
  const asReporter = readerFor(req.reporterId);
  if (asReporter) {
    try {
      await runMapStrict({ plan, user: asReporter });
      return;
    } catch (e) {
      if (!isUserAuthError(e)) throw e;
      console.warn(`map ${plan.id}: cannot read as the requester (${e.message.slice(0, 120)}), using the app`);
    }
  }
  await runMap({ plan, user: app });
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

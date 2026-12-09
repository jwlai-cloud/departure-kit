// Jobs that can take longer than the 25 s resolver limit run in the async consumer
// (DDG ADR 0004). The consumer has no user, and cannot act as one (ADR 0004 here), so
// it works as the app: the first map of a JSM request, and the handover page.
import api from '@forge/api';
import { chat } from '@forge/llm';
import { Queue } from '@forge/events';
import { createLlm, MODELS } from '@codegeist/llm';
import { route, jira, rethrowAuth } from './atlassian.js';
import { upsertHandoverPage } from './execute.js';
import { kvs, getPlan, setPlan, indexPlan, getConfig, withMarks, claimRequest, releaseHandoverWrite } from './store.js';
import { mapPerson } from './map.js';
import { rank, suggest, mergeRemap } from './lib/plan.js';
import { HANDOVER_SYSTEM, handoverUser, validateHandover, fallbackHandover, handoverStorage } from './lib/handover.js';
import { leaverFromRequest, DEPARTURE_REQUEST_TYPE, ACCOUNT_ID } from './lib/request.js';
import { getRequest, commentOnRequest } from './jsm.js';
import { retry } from './lib/retry.js';
import { dailyCap, reasonCode } from './lib/fallback.js';

const llm = createLlm({ chat, store: kvs, dailyCap: dailyCap() });
const queue = new Queue({ key: 'dk-jobs' });
// Resolvers have 25 s in all, so they pass shorter waits than the trigger's default.
export const enqueue = (body, waits) => retry(() => queue.push({ body }), { label: `queue push ${body.type}`, ...(waits && { waits }) });
export const RESOLVER_WAITS = [500, 1500];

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
export async function runMap({ plan, user, viewerId }) {
  const app = api.asApp();
  let mapped;
  try {
    const siteUrl = plan.siteUrl || (await siteUrlOf(app));
    const { items, teammates, sources, graphOk } = await mapPerson({ user, app, accountId: plan.leaver.accountId, siteUrl, viewerId });
    mapped = { siteUrl, sources, teammates, graphRead: graphOk, ranked: suggest(rank(items, plan.leaver.accountId), plan.leaver.accountId, teammates, { avoid: plan.managerId }) };
  } catch (e) {
    rethrowAuth(e);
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
  return next;
}

export const planUrl = async (plan) => {
  const { appPageUrl } = await getConfig();
  return appPageUrl ? `${appPageUrl}?plan=${plan.id}` : `${plan.siteUrl}/jira/apps`;
};

// The JSM trigger lands here: check the request type, find the leaver, start a plan.
// A display name goes into the agent goal and the plan list: one line, at most 100 characters.
const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'the person leaving';

export async function runRequest({ issueKey, newPlan }) {
  const app = api.asApp();
  const req = await getRequest(app, issueKey);
  const { requestTypeId } = await getConfig();
  if (!req) return;
  const ownType = req.requestTypeName === DEPARTURE_REQUEST_TYPE;
  // A borrowed request type (the demo's fallback) carries other requests too: only a
  // summary starting with "Departure:" counts there, and anything else is left alone.
  const borrowed = !ownType && requestTypeId && req.requestTypeId === requestTypeId && /^\s*departure\s*:/i.test(req.summary ?? '');
  if (!ownType && !borrowed) return;
  const who = leaverFromRequest(req);
  let leaver = null;
  // A mention's ID and text come from the request text, which the requester controls. Check
  // the ID's shape (it goes into JQL and CQL), then take the person from Jira's user record:
  // an active Atlassian account, named by its display name, never by the mention text.
  if (who?.accountId && ACCOUNT_ID.test(who.accountId)) {
    // Not found is no leaver; any other error (5xx, 429) throws, so the queue retries before
    // the request is claimed.
    const u = await jira(app, route`/rest/api/3/user?accountId=${who.accountId}`).catch((e) => {
      if ([400, 404].includes(e.status)) return null;
      throw e;
    });
    if (u?.accountId === who.accountId && u.accountType === 'atlassian' && u.active !== false) leaver = { accountId: u.accountId, name: cleanName(u.displayName) };
  }
  // A bad mention means no leaver: its text is not searched for. Only "Leaver: <name>" is.
  if (!who?.accountId && who?.name) {
    const found = await jira(app, route`/rest/api/3/user/search?query=${who.name}&maxResults=5`);
    const person = (found ?? []).find((u) => u.accountType === 'atlassian' && u.active);
    if (person && ACCOUNT_ID.test(person.accountId)) leaver = { accountId: person.accountId, name: cleanName(person.displayName) };
  }
  if (!(await claimRequest(issueKey))) return console.warn(`request ${issueKey} already has a plan`);
  if (!leaver) {
    await commentOnRequest(app, issueKey, 'Departure Kit could not tell who is leaving. Add "Leaver: <full name>" to the description, then raise the request again.').catch(() => {});
    return;
  }
  // Nothing is mapped here: there is no signed-in person to read as or filter for, and the
  // reporter of a JSM request can be set by someone else (ADR 0005, security review of
  // PR #34). The plan waits until the reporter or a Jira admin opens it and maps it with
  // their own access. Only the leaver's name goes on the request.
  const plan = await newPlan({ leaver, requestKey: issueKey, reporterId: req.reporterId, status: 'waiting' });
  await commentOnRequest(
    app,
    issueKey,
    // Public comment: no names. The leaver was found by a search on the requester's text,
    // so naming them here would confirm a full name to a portal customer.
    `Departure Kit is ready to plan this handover. The person who raised this request, or a Jira admin, opens the plan and maps the work with their own access: ${await planUrl(plan)}`,
  ).catch((e) => console.warn(`could not comment on ${issueKey}: ${e.message}`));
}

// Re-render the handover page with what is already decided (summary, questions) plus the
// interview answers and the current status. No model call (#9).
// Skips while the page is being rewritten: that write reads the answers just before it
// saves. Each try reads the plan fresh, so the last write carries every answer saved so
// far; a version conflict with another write is retried once.
export async function runHandoverRefresh({ planId }) {
  for (let attempt = 1; ; attempt++) {
    const plan = await withMarks(await getPlan(planId));
    if (!plan?.handover?.pageId || plan.handover.status !== 'done') return;
    try {
      await upsertHandoverPage(api.asApp(), plan, handoverStorage(plan, { summary: plan.handover.summary ?? '', questions: plan.handover.questions ?? [] }), await getConfig());
      console.log(`handover ${planId}: refreshed with ${Object.keys(plan.answers ?? {}).length} answers`);
      return;
    } catch (e) {
      if (attempt >= 2) throw e;
      console.warn(`handover ${planId}: refresh retried after ${e.message.slice(0, 120)}`);
    }
  }
}

export async function runHandover({ planId, lock }) {
  try {
    await writeHandover(planId);
  } finally {
    await releaseHandoverWrite(planId, lock).catch(() => {});
  }
}

async function writeHandover(planId) {
  const plan = await withMarks(await getPlan(planId));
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
    const config = await getConfig();
    // Re-read just before writing: the model call takes minutes, and interview answers
    // or owner changes made meanwhile must be on the page.
    const latest = await withMarks(await getPlan(planId));
    const page = await upsertHandoverPage(api.asApp(), latest, handoverStorage(latest, value), config);
    await setPlan({ ...(await getPlan(planId)), handover: { ...page, status: 'done', source, ...(reason && { reasonCode: reasonCode(reason) }), summary: value.summary, questions: value.questions, at: new Date().toISOString() } });
  } catch (e) {
    console.error(`handover page failed: ${e.message}`);
    await setPlan({ ...(await getPlan(planId)), handover: { ...(plan.handover ?? {}), status: 'error', error: e.message.slice(0, 300) } });
  }
}

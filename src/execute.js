// Execute what an API allows (ADR 0002). Jira reassignment runs as the manager (asUser).
// Page owner changes run as the app behind the checks in changePageOwnerFor (ADR 0006).
import { route, jira, confluence, createPage } from './atlassian.js';
import { canOnPage } from './map.js';

// Which space the handover page goes in (Fable S1):
// - the demo leaver's plan: the demo space;
// - any other plan: the space holding most of the leaver's pages, among those where the
//   plan's manager may edit the space home page (Confluence has no check for "may create
//   pages here": permission/check refuses operation "create"; edit rights on the home page
//   stand in for it). No such space: an error that says what to do.
export async function handoverSpace(app, plan, config = {}) {
  if (config.demoSpaceId && plan.leaver?.accountId && plan.leaver.accountId === config.demoLeaverId) return config.demoSpaceId;
  const counts = new Map();
  for (const i of plan.items ?? []) if (i.kind === 'page' && i.spaceId) counts.set(i.spaceId, (counts.get(i.spaceId) ?? 0) + 1);
  const spaces = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  for (const id of spaces.slice(0, 5)) {
    const space = await confluence(app, route`/wiki/api/v2/spaces/${id}`).catch(() => null);
    if (!space?.homepageId || !plan.managerId) continue;
    if ((await canOnPage(app, space.homepageId, plan.managerId, 'update')).ok) return String(id);
  }
  throw new Error(`No Confluence space where you can write the handover page: none of ${plan.leaver?.name ?? 'the leaver'}'s pages is in a space where you may edit the home page. Ask a space admin for edit rights in the team's space, then write the page again.`);
}

export async function reassignIssue(client, issueKey, accountId) {
  await jira(client, route`/rest/api/3/issue/${issueKey}/assignee`, { method: 'PUT', body: { accountId } });
  const check = await jira(client, route`/rest/api/3/issue/${issueKey}?fields=assignee`);
  if (check.fields?.assignee?.accountId !== accountId) throw new Error('Jira accepted the change but the assignee did not change.');
}

// The v2 page PUT spec has no ownerId field (ADR 0002). Try it and read the page back:
// -> true if the owner really changed, false if Confluence ignored the field.
export async function changePageOwner(client, pageId, accountId) {
  const page = await confluence(client, route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  await confluence(client, route`/wiki/api/v2/pages/${pageId}`, {
    method: 'PUT',
    body: {
      id: String(pageId),
      status: 'current',
      title: page.title,
      body: { representation: 'storage', value: page.body?.storage?.value ?? '' },
      version: { number: (page.version?.number ?? 1) + 1, message: 'Departure Kit: page owner changed' },
      ownerId: accountId,
    },
  });
  const after = await confluence(client, route`/wiki/api/v2/pages/${pageId}`);
  return after.ownerId === accountId;
}

// The Jira page can't give Confluence consent (ADR 0006), so the owner change runs as the
// app. Confluence's own "Change owner" needs more than edit rights, and there is no check
// for that, so the app only does the narrow handover case:
// - the page is still owned by the leaver,
// - the manager may edit it (edit level, not owner or space admin),
// - the new owner may read it.
// -> true if the owner changed, false if Confluence ignored the field.
export async function changePageOwnerFor(app, { pageId, accountId, managerId, leaverId }) {
  const checkFailed = (c) => new Error(`Could not check access to the page: ${c.error.slice(0, 120)}`);
  const page = await confluence(app, route`/wiki/api/v2/pages/${pageId}`);
  if (page.ownerId !== leaverId) throw new Error('The leaver no longer owns this page, so the app won\'t change its owner.');
  const manager = await canOnPage(app, pageId, managerId, 'update');
  if (!manager.ok) throw manager.error ? checkFailed(manager) : new Error('You can\'t edit this page, so the app won\'t change its owner for you.');
  const owner = await canOnPage(app, pageId, accountId, 'read');
  if (!owner.ok) throw owner.error ? checkFailed(owner) : new Error('The new owner can\'t read this page. Pick someone who can.');
  return changePageOwner(app, pageId, accountId);
}

// Create the handover page, or update it if the plan already has one. -> { pageId, url }
// Space: `spaceId` (the demo space) if given, else the space of the leaver's first page,
// else the first global space.
// `config`: the app config (demo space and leaver). Only a new page needs a space.
export async function upsertHandoverPage(client, plan, storage, config = {}) {
  if (plan.handover?.pageId) {
    const cur = await confluence(client, route`/wiki/api/v2/pages/${plan.handover.pageId}`);
    await confluence(client, route`/wiki/api/v2/pages/${plan.handover.pageId}`, {
      method: 'PUT',
      body: { id: plan.handover.pageId, status: 'current', title: cur.title, body: { representation: 'storage', value: storage }, version: { number: cur.version.number + 1 } },
    });
    return { pageId: plan.handover.pageId, url: plan.handover.url };
  }
  const space = await handoverSpace(client, plan, config);
  // Unique per plan: two plans for the same person on the same day must not collide
  // (Confluence refuses a duplicate title in a space; seen on the dev site).
  const ref = [plan.requestKey, `plan ${plan.id.slice(0, 8)}`].filter(Boolean).join(', ');
  const title = `Handover: ${plan.leaver.name} (${plan.createdAt.slice(0, 10)}, ${ref})`.slice(0, 255); // Confluence max
  const created = await createPage(client, { spaceId: space, title, storage });
  return { pageId: created.id, url: created.url };
}

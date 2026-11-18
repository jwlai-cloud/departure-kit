// Execute what an API allows (ADR 0002). Everything runs as the manager (asUser), so
// Jira and Confluence permissions decide what moves, not the app.
import { route, jira, confluence, createPage } from './atlassian.js';
import { canOnPage } from './map.js';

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
// app, and only if the manager may edit the page themself. -> true if the owner changed.
export async function changePageOwnerFor(app, pageId, accountId, managerId) {
  const may = await canOnPage(app, pageId, managerId, 'update');
  if (!may.ok) throw new Error(may.error ? `Could not check your access to the page: ${may.error.slice(0, 120)}` : 'You can\'t edit this page, so the app won\'t change its owner for you.');
  return changePageOwner(app, pageId, accountId);
}

// Create the handover page, or update it if the plan already has one. -> { pageId, url }
// Space: `spaceId` (the demo space) if given, else the space of the leaver's first page,
// else the first global space.
export async function upsertHandoverPage(client, plan, storage, spaceId) {
  if (plan.handover?.pageId) {
    const cur = await confluence(client, route`/wiki/api/v2/pages/${plan.handover.pageId}`);
    await confluence(client, route`/wiki/api/v2/pages/${plan.handover.pageId}`, {
      method: 'PUT',
      body: { id: plan.handover.pageId, status: 'current', title: cur.title, body: { representation: 'storage', value: storage }, version: { number: cur.version.number + 1 } },
    });
    return { pageId: plan.handover.pageId, url: plan.handover.url };
  }
  let space = spaceId || plan.items.find((i) => i.kind === 'page' && i.spaceId)?.spaceId;
  if (!space) {
    space = (await confluence(client, route`/wiki/api/v2/spaces?type=global&limit=1`)).results?.[0]?.id;
    if (!space) throw new Error('No Confluence space to write the handover page in.');
  }
  // Unique per plan: two plans for the same person on the same day must not collide
  // (Confluence refuses a duplicate title in a space; seen on the dev site).
  const ref = [plan.requestKey, `plan ${plan.id.slice(0, 8)}`].filter(Boolean).join(', ');
  const title = `Handover: ${plan.leaver.name} (${plan.createdAt.slice(0, 10)}, ${ref})`.slice(0, 255); // Confluence max
  const created = await createPage(client, { spaceId: space, title, storage });
  return { pageId: created.id, url: created.url };
}

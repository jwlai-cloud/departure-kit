// Execute what an API allows (ADR 0002). Everything runs as the manager (asUser), so
// Jira and Confluence permissions decide what moves, not the app.
import { route, jira, confluence } from './atlassian.js';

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

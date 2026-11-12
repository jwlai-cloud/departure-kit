// Jira and Confluence REST calls. Product APIs only: no outside fetch (ADR 0003).
import api, { route } from '@forge/api';

export { route };
export const asApp = () => api.asApp();
export const asUser = () => api.asUser();

// The one place that decides how reads run as a person (app ADR 0005, shared ADR 0009).
// - In a resolver, the signed-in person: api.asUser().
// - In a queued step, by offline impersonation: api.asUser(accountId). Works only for the
//   read scopes marked allowImpersonation in the manifest. Teamwork Graph needs this: it
//   has no app access.
// - No person (a schedule): null, and callers fall back to the app and say so.
export const readerFor = (accountId) => (accountId ? api.asUser(accountId) : null);

// True when a call failed because impersonation or consent is not in place for this person.
export const isUserAuthError = (e) => /NO_IMPERSONATION_SCOPES_DEFINED|AUTH_TYPE_UNAVAILABLE|Authentication Required/.test(String(e?.message ?? e));

// asUser() calls throw this when the person has not yet allowed the app. Forge turns it
// into the consent prompt, but only if it reaches the UI. Never swallow it in a catch.
export function rethrowAuth(e) {
  if (e?.message === 'Authentication Required' || e?.name === 'NEEDS_AUTHENTICATION_ERR') throw e;
}

async function call(client, product, path, options) {
  const res = await client[product](path, {
    method: options?.method ?? (options?.body ? 'POST' : 'GET'),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...(options?.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${product} ${res.status}: ${text.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : null;
}

export const jira = (client, path, options) => call(client, 'requestJira', path, options);
export const confluence = (client, path, options) => call(client, 'requestConfluence', path, options);

// -> { id, key, summary, description (ADF), projectKey, components: [names], labels: [] }
export async function getIssue(client, idOrKey) {
  const i = await jira(client, route`/rest/api/3/issue/${idOrKey}?fields=summary,description,project,labels,components`);
  return {
    id: i.id,
    key: i.key,
    summary: i.fields.summary,
    description: i.fields.description,
    projectKey: i.fields.project?.key,
    components: (i.fields.components ?? []).map((c) => c.name),
    labels: i.fields.labels ?? [],
  };
}

// -> { id, title, spaceId, storage, url, siteUrl }
export async function getPage(client, pageId) {
  const p = await confluence(client, route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  const base = p._links?.base ?? '';
  return {
    id: String(p.id),
    title: p.title,
    spaceId: p.spaceId,
    storage: p.body?.storage?.value ?? '',
    url: base + (p._links?.webui ?? ''),
    siteUrl: base.replace(/\/wiki$/, ''),
  };
}

// -> { id, url, editUrl }
export async function createPage(client, { spaceId, parentId, title, storage, draft = false }) {
  const p = await confluence(client, route`/wiki/api/v2/pages`, {
    body: {
      spaceId,
      status: draft ? 'draft' : 'current',
      title,
      ...(parentId ? { parentId } : {}),
      body: { representation: 'storage', value: storage },
    },
  });
  const base = p._links?.base ?? '';
  return { id: String(p.id), url: base + (p._links?.webui ?? ''), editUrl: base + (p._links?.editui ?? p._links?.webui ?? '') };
}

// Comment on a work item. `parts` is a list of paragraphs; each paragraph is a
// list of strings or { text, href } links.
export function addComment(client, issueIdOrKey, parts) {
  const body = {
    type: 'doc',
    version: 1,
    content: parts.map((p) => ({
      type: 'paragraph',
      content: p.map((x) =>
        typeof x === 'string' ? { type: 'text', text: x } : { type: 'text', text: x.text, marks: [{ type: 'link', attrs: { href: x.href } }] },
      ),
    })),
  };
  return jira(client, route`/rest/api/3/issue/${issueIdOrKey}/comment`, { body: { body } });
}

// Teamwork Graph (Preview). Errors can come back as HTTP 200 with an `errors` array,
// and a missing scope silently drops rows, so callers treat empty as "unknown" (ADR 0001).
export async function graph(client, query, variables) {
  const res = await client.requestTeamworkGraph(query, variables);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`graph ${res.status}: ${text.slice(0, 300)}`);
  }
  if (!res.ok || json.errors?.length) {
    const err = new Error(`graph ${res.status}: ${JSON.stringify(json.errors ?? json).slice(0, 400)}`);
    err.status = res.status;
    err.codes = (json.errors ?? []).map((e) => e.extensions?.code);
    throw err;
  }
  return json.data;
}

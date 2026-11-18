// Jira and Confluence REST calls. Product APIs only: no outside fetch (ADR 0003).
import api, { route } from '@forge/api';

export { route };
export const asApp = () => api.asApp();
export const asUser = () => api.asUser();

// asUser() calls throw this when the person has not yet allowed the app. Forge turns it
// into the consent prompt, but only if it reaches the UI. Never swallow it in a catch.
export const isConsentError = (e) => e?.message === 'Authentication Required' || e?.name === 'NEEDS_AUTHENTICATION_ERR';

export function rethrowAuth(e, where = '') {
  if (isConsentError(e)) {
    // Which call needed consent: Jira, Confluence and graph scopes can differ.
    console.warn(`consent needed${where ? ` at ${where}` : ''}: ${String(e?.stack ?? '').split('\n').slice(1, 4).join(' | ')}`);
    throw e;
  }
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
// and a missing scope silently drops rows, so callers treat empty as "unknown" (ADR 0001, still true under ADR 0007).
export async function graph(client, query, variables, operationName) {
  const res = await client.requestTeamworkGraph(query, variables, operationName);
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

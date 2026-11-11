import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { graph } from './atlassian.js';

const resolver = new Resolver();

// SPIKE (ADR 0001): run a raw graph query as the user. Removed after the spike.
resolver.define('spikeGraph', async ({ payload, context }) => {
  try {
    const data = await graph(api.asUser(), payload.query, { ...(payload.variables ?? {}) });
    return { ok: true, me: context.accountId, data };
  } catch (e) {
    return { ok: false, me: context.accountId, error: e.message };
  }
});

resolver.define('spikeRest', async ({ payload }) => {
  const client = payload.asApp ? api.asApp() : api.asUser();
  const fn = payload.product === 'confluence' ? 'requestConfluence' : 'requestJira';
  const res = await client[fn](route`${payload.path}`, {
    method: payload.method ?? 'GET',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...(payload.body ? { body: JSON.stringify(payload.body) } : {}),
  });
  return { status: res.status, text: (await res.text()).slice(0, 20000) };
});

export const handler = resolver.getDefinitions();
export async function onIssueCreated() {}
export async function runJob() {}

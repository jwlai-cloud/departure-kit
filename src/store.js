// All Departure Kit state lives on the Jira side of the install (UI, trigger and
// consumer are Jira modules). Forge storage is split per product (DDG ADR 0005), so
// nothing here is read from the Confluence side.
import { kvs } from '@forge/kvs';

export { kvs };
export const getPlan = (id) => kvs.get(`plan:${id}`);
export const setPlan = (plan) => kvs.set(`plan:${plan.id}`, plan);

// ponytail: one key holds the list of plans (newest first, 50 max). Move to a Custom
// Entity with an index if a site runs more than 50 handovers.
export async function listPlans() {
  return (await kvs.get('plans')) ?? [];
}
export async function indexPlan(plan) {
  const entry = { id: plan.id, leaverName: plan.leaver.name, requestKey: plan.requestKey ?? '', createdAt: plan.createdAt, status: plan.status };
  const list = (await listPlans()).filter((p) => p.id !== plan.id);
  await kvs.set('plans', [entry, ...list].slice(0, 50));
}

export const getConfig = async () => (await kvs.get('config')) ?? {};
export const setConfig = async (patch) => kvs.set('config', { ...(await getConfig()), ...patch });

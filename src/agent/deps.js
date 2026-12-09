// Storage the tools need. Separate from tools.js so `Object.values(tools)` holds only
// tools, and loaded lazily so tests can replace these without Forge KVS.
const store = () => import('../store.js');
export const deps = {
  getPlan: async (id) => (await store()).getPlan(id),
  setPlan: async (plan) => (await store()).setPlan(plan),
  getConfig: async () => (await store()).getConfig(),
  setMark: async (planId, itemId, mark) => (await store()).setMark(planId, itemId, mark),
  withMarks: async (plan) => (await store()).withMarks(plan),
  getWrite: async (key) => (await store()).getWrite(key),
  setWrite: async (key, result) => (await store()).setWrite(key, result),
  claimHandoverWrite: async (planId) => (await store()).claimHandoverWrite(planId),
  releaseHandoverWrite: async (planId, token) => (await store()).releaseHandoverWrite(planId, token),
};

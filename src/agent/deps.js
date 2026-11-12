// Storage the tools need. Separate from tools.js so `Object.values(tools)` holds only
// tools, and loaded lazily so tests can replace these without Forge KVS.
export const deps = {
  getPlan: async (id) => (await import('../store.js')).getPlan(id),
  setPlan: async (plan) => (await import('../store.js')).setPlan(plan),
  getConfig: async () => (await import('../store.js')).getConfig(),
};

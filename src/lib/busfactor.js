// Bus-factor view (#10): "if this person left tomorrow". For one team's open work (a Jira
// project), rank the people it is assigned to by how much would be stranded: work only they
// have touched first, then work at risk (due soon, high priority), then everything open. Pure, so it is tested
// without Forge. Uses the same risk rules as a handover plan (riskOf).
import { riskOf } from './plan.js';

// items: issue items as the map builds them, plus `assignee: { accountId, name }`.
// -> [{ accountId, name, open, onlyThem, atRisk, top: [{ key, title, url, reasons }] }]
export function busFactor(items, now = new Date()) {
  const people = new Map();
  for (const item of items) {
    const a = item.assignee;
    if (!a?.accountId) continue;
    const p = people.get(a.accountId) ?? { accountId: a.accountId, name: a.name ?? a.accountId, open: 0, onlyThem: 0, atRisk: 0, scored: [] };
    const risk = riskOf(item, a.accountId, now);
    p.open += 1;
    if (risk.onlyYou) p.onlyThem += 1;
    if (risk.level !== 'low') p.atRisk += 1; // medium or high: due soon, high priority, only them
    p.scored.push({ item, risk });
    people.set(a.accountId, p);
  }
  return [...people.values()]
    .map(({ scored, ...p }) => ({
      ...p,
      top: scored
        .sort((x, y) => Number(y.risk.onlyYou) - Number(x.risk.onlyYou) || y.risk.score - x.risk.score)
        .slice(0, 3)
        .map(({ item, risk }) => ({ key: item.key, title: item.title, url: item.url, reasons: risk.reasons })),
    }))
    .sort((a, b) => b.onlyThem - a.onlyThem || b.atRisk - a.atRisk || b.open - a.open || a.name.localeCompare(b.name));
}

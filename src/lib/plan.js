// Risk ranking and owner suggestions. Pure functions, no Forge imports, so they run
// under `node --test`.
//
// An item is anything the leaver owns:
// { id, kind: 'jira'|'page'|'goal'|'project'|'team', title, url, key?, status?, dueDate?,
//   priority?, customerFacing?, contributors: [{ accountId, name, count }] }
// `contributors` are the other people who touched the item (graph neighbours or REST
// co-contributors). The leaver is filtered out here, so callers need not.
// `contributorsKnown: false` means nobody was asked (goals, projects) or the read failed:
// such an item is never "only you", because we do not know.

const KIND_WEIGHT = { goal: 30, project: 25, jira: 20, page: 10, team: 5 };
const DAY = 86_400_000;

// -> { score, level: 'high'|'medium'|'low', onlyYou, reasons: [string] }
export function riskOf(item, leaverId, now = new Date()) {
  const others = (item.contributors ?? []).filter((c) => c.accountId && c.accountId !== leaverId);
  const onlyYou = others.length === 0 && item.kind !== 'team' && item.contributorsKnown !== false;
  const reasons = [];
  let score = KIND_WEIGHT[item.kind] ?? 10;
  if (onlyYou) {
    score += 100;
    reasons.push('No one else has worked on this');
  }
  if (item.contributorsKnown === false) reasons.push('Other contributors not checked');
  if (item.dueDate) {
    const days = (Date.parse(item.dueDate) - now.getTime()) / DAY;
    if (days < 0) {
      score += 25;
      reasons.push('Overdue');
    } else if (days <= 30) {
      score += 20;
      reasons.push(`Due in ${Math.ceil(days)} days`);
    }
  }
  if (/^(highest|high|critical|blocker)$/i.test(item.priority ?? '')) {
    score += 15;
    reasons.push(`${item.priority} priority`);
  }
  if (item.customerFacing) {
    score += 15;
    reasons.push('Customer-facing');
  }
  const level = score >= 100 ? 'high' : score >= 35 ? 'medium' : 'low';
  return { score, level, onlyYou, reasons };
}

// Rank items, "only you" first, then by score, then by title for a stable order.
export function rank(items, leaverId, now = new Date()) {
  return items
    .map((item) => ({ ...item, risk: riskOf(item, leaverId, now) }))
    .sort((a, b) => Number(b.risk.onlyYou) - Number(a.risk.onlyYou) || b.risk.score - a.risk.score || String(a.title).localeCompare(String(b.title)));
}

// Owner suggestions for every ranked item.
// - Direct contributors to the item come first, weighted by how much they touched it.
// - Teammates are the fallback for "only you" items, weighted by how many of the
//   leaver's other items they touched (a graph neighbour in the wider sense).
// - Each pick adds load, so one person does not get everything (ties go to the
//   person with less handed to them so far).
// ponytail: greedy, in rank order. A global assignment solver is not worth it for tens of items.
// -> items with { suggestion: { accountId, name, why } | null, alternatives: [...] }
// `avoid` (the plan's manager): suggested only when nobody else fits. The manager is
// often a contributor (and is one on a small demo site, Fable J2), but handing the work
// to yourself is rarely the plan.
export function suggest(rankedItems, leaverId, teammates = [], { avoid } = {}) {
  const people = new Map(); // accountId -> { name, overall }
  const note = (p, n) => {
    if (!p.accountId || p.accountId === leaverId) return;
    const cur = people.get(p.accountId) ?? { name: p.name ?? p.accountId, overall: 0 };
    cur.overall += n;
    if (p.name) cur.name = p.name;
    people.set(p.accountId, cur);
  };
  // One per item the person touched, however many times: "works on N of the leaver's items".
  for (const item of rankedItems) for (const id of new Set((item.contributors ?? []).map((c) => c.accountId))) note((item.contributors ?? []).find((c) => c.accountId === id), 1);
  for (const t of teammates) note(t, 0);

  const load = new Map();
  return rankedItems.map((item) => {
    const direct = new Map();
    for (const c of item.contributors ?? []) {
      if (!c.accountId || c.accountId === leaverId) continue;
      direct.set(c.accountId, (direct.get(c.accountId) ?? 0) + (c.count ?? 1));
    }
    const candidates = [...people.entries()].map(([accountId, p]) => {
      const d = direct.get(accountId) ?? 0;
      const why = d
        ? `Worked on this item (${d} time${d === 1 ? '' : 's'})`
        : p.overall
          ? `Works on ${p.overall} of the leaver's other items`
          : 'Same team';
      // Direct work beats everything; then overlap with the leaver's work; then load.
      return { accountId, name: p.name, why, score: d * 100 + p.overall * 10 - (load.get(accountId) ?? 0) * 5 };
    });
    if (item.kind === 'team') return { ...item, suggestion: null, alternatives: [] };
    candidates.sort((a, b) => Number(a.accountId === avoid) - Number(b.accountId === avoid) || b.score - a.score || a.name.localeCompare(b.name));
    const [top, ...rest] = candidates;
    if (top) load.set(top.accountId, (load.get(top.accountId) ?? 0) + 1);
    const strip = ({ accountId, name, why }) => ({ accountId, name, why });
    return { ...item, suggestion: top ? strip(top) : null, alternatives: rest.slice(0, 2).map(strip) };
  });
}

// Merge a fresh map into a plan that may already have decisions and executed items.
// - Items in the new map keep what the manager did (owner picked, done, failed, notes).
// - Items missing from the new map are kept if they were handled, marked `stale`, so the
//   record of a reassignment never disappears. Untouched missing items are dropped.
export function mergeRemap(oldItems, newItems) {
  const before = new Map((oldItems ?? []).map((i) => [i.id, i]));
  const handled = (i) => (i.status && i.status !== 'open') || !!i.decision;
  const merged = newItems.map((i) => {
    const o = before.get(i.id);
    before.delete(i.id);
    if (!o) return { ...i, status: 'open' };
    const { status, decision, note, how, by, at } = o;
    return { ...i, status: status ?? 'open', ...(decision ? { decision } : {}), ...(note ? { note } : {}), ...(how ? { how } : {}), ...(by ? { by, at } : {}) };
  });
  const kept = [...before.values()].filter(handled).map((i) => ({ ...i, stale: true }));
  return [...merged, ...kept];
}

// Jira and pages move by API (ADR 0002). The rest is a checklist task: what to do by hand.
const TASK = {
  goal: 'Change the goal owner in Goals, then mark done.',
  project: 'Change the project owner in Projects, then mark done.',
  team: 'Tell the team who their new contact is, then mark done.',
};
export const checklistTask = (item) => TASK[item.kind] ?? (item.kind === 'jira' || item.kind === 'page' ? null : 'Hand this over by hand, then mark done.');

// The handover is done when every item is executed or its task is checked off.
export function progress(items) {
  const done = items.filter((i) => i.status === 'done').length;
  return { done, total: items.length, complete: items.length > 0 && done === items.length };
}

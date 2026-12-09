// What a finished Handover agent run did, for the departure request (#24). Built by code
// from the run's audit trace, never by the model: counts only, no names (public comment).
// Counted: plan writes (effect 'write': reassignments, owner changes, checklist tasks, the
// handover page). Not counted: reads, irreversible actions (comments, resolving the request,
// which aren't plan items) and calls the rules refused before any approval (nothing tried).
const REFUSED = /^refused before approval/;

export function runCounts(trace) {
  const writes = trace.filter((e) => e.kind === 'tool' && e.effect === 'write' && !REFUSED.test(e.error ?? ''));
  // A change counts only when its read-back confirms it ("owner unchanged" means Confluence ignored it).
  const confirmed = (e) => e.ok && !e.denied && e.readBack && !/unchanged/i.test(e.readBack);
  return {
    changed: writes.filter(confirmed).length,
    failed: writes.filter((e) => !e.denied && !confirmed(e)).length,
    rejected: writes.filter((e) => e.denied).length,
  };
}

const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;

// -> the public comment text, or null for a finished run that tried no change. A run that
// stops early always reports, so the requester knows the agent didn't finish.
export function runReport(status, trace) {
  const { changed, failed, rejected } = runCounts(trace);
  if (!changed && !failed && !rejected && status === 'done') return null;
  const parts = [changed ? `${n(changed, 'change was', 'changes were')} made and confirmed` : 'no change was made'];
  if (failed) parts.push(`${n(failed, 'change', 'changes')} did not go through and ${failed === 1 ? 'is' : 'are'} left for the manager to do by hand`);
  if (rejected) parts.push(`${n(rejected, 'proposal was', 'proposals were')} rejected by the manager`);
  const end = status === 'done' ? 'The handover agent finished' : 'The handover agent stopped before it finished';
  return `${end}: ${parts.join('; ')}. The plan shows each item.`;
}

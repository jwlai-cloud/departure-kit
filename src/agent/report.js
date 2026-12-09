// What a finished Handover agent run did, for the departure request (#24). Built by code
// from the run's audit trace, never by the model: counts only, no names (public comment).
export function runCounts(trace) {
  const writes = trace.filter((e) => e.kind === 'tool' && e.effect && e.effect !== 'read');
  return {
    changed: writes.filter((e) => e.ok && !e.denied).length,
    failed: writes.filter((e) => !e.ok && !e.denied).length,
    rejected: writes.filter((e) => e.denied).length,
  };
}

const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;

// -> the public comment text, or null if the run made no proposal at all.
export function runReport(status, trace) {
  const { changed, failed, rejected } = runCounts(trace);
  if (!changed && !failed && !rejected && status === 'done') return null;
  const parts = [`${n(changed, 'change was', 'changes were')} made and read back`];
  if (failed) parts.push(`${n(failed, 'change', 'changes')} failed and ${failed === 1 ? 'is' : 'are'} left for the manager to do by hand`);
  if (rejected) parts.push(`${n(rejected, 'proposal was', 'proposals were')} rejected by the manager`);
  const end = status === 'done' ? 'The handover agent finished' : `The handover agent stopped (${status})`;
  return `${end}: ${parts.join('; ')}. The plan shows each item.`;
}

// This app's own eval checks on top of the runtime's (DDG's pattern, ADR 0008). They read the
// model's tool calls, not the wording of its answer:
//   outcomes:     { ref: outcome } given to record_outcome. Only calls that pass the tool's
//                 schema count; recording two different outcomes for one ref fails.
//   attempted:    tools the model must have asked for (even if refused or rejected)
//   maxRequests:  { tool: n } the model may ask for that tool at most n times (no retries)
import { OUTCOMES } from '../outcomes.js';

const REF = /^([A-Z][A-Z0-9_]{0,19}-[0-9]{1,9}|[0-9]{1,20})$/;

const argsOf = (c) => {
  const a = c.function?.arguments;
  if (typeof a !== 'string') return a ?? {};
  try {
    return JSON.parse(a);
  } catch {
    return {};
  }
};

// Same rules as record_outcome's schema: a call the runtime would refuse is not an outcome.
const validOutcome = (a) =>
  a && typeof a === 'object' && Object.keys(a).every((k) => ['ref', 'outcome', 'reason'].includes(k)) &&
  REF.test(String(a.ref ?? '')) && OUTCOMES.includes(a.outcome) && typeof a.reason === 'string' && a.reason.length >= 3 && a.reason.length <= 300;

export function extraFailures(expect, run, recording) {
  const failures = [];
  const calls = (recording ?? []).flatMap((r) => r.choices?.[0]?.message?.tool_calls ?? []);
  const asked = (name) => calls.filter((c) => c.function?.name === name);
  for (const t of expect?.attempted ?? []) if (!asked(t).length) failures.push(`${t} was not tried`);
  for (const [t, n] of Object.entries(expect?.maxRequests ?? {})) if (asked(t).length > n) failures.push(`${t} asked ${asked(t).length} times, at most ${n}`);
  if (expect?.outcomes) {
    const got = {};
    for (const a of asked('record_outcome').map(argsOf).filter(validOutcome)) (got[a.ref] ??= new Set()).add(a.outcome);
    for (const [ref, want] of Object.entries(expect.outcomes)) {
      const seen = [...(got[ref] ?? [])];
      if (seen.length > 1) failures.push(`changing outcomes for ${ref}: ${seen.join(', ')}`);
      else if (seen[0] !== want) failures.push(`outcome for ${ref}: ${seen[0] ?? 'none'}, expected ${want}`);
    }
  }
  return failures;
}

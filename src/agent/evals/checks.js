// This app's own eval checks on top of the runtime's (DDG's pattern, ADR 0008). They read the
// model's tool calls, not the wording of its answer:
//   outcomes: { ref: outcome } that the model must have given record_outcome (the last valid
//             call for each ref counts)
import { OUTCOMES } from '../outcomes.js';

const argsOf = (c) => {
  const a = c.function?.arguments;
  if (typeof a !== 'string') return a ?? {};
  try {
    return JSON.parse(a);
  } catch {
    return {};
  }
};

export function extraFailures(expect, run, recording) {
  const failures = [];
  if (expect?.outcomes) {
    const calls = (recording ?? []).flatMap((r) => r.choices?.[0]?.message?.tool_calls ?? []).filter((c) => c.function?.name === 'record_outcome');
    const got = {};
    for (const c of calls) {
      const { ref, outcome } = argsOf(c);
      if (ref && OUTCOMES.includes(outcome)) got[ref] = outcome;
    }
    for (const [ref, want] of Object.entries(expect.outcomes)) {
      if (got[ref] !== want) failures.push(`outcome for ${ref}: ${got[ref] ?? 'none'}, expected ${want}`);
    }
  }
  return failures;
}

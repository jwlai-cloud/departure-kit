// When the model is not used (#8): the daily cap is reached, or the model call times out
// or fails. The code-built results still work; these lines say so in plain words.
// The browser gets a code ('cap', 'timeout', 'other'), never the raw error text.

// One cap for every model call in this install (the wrapper and the agent share the KVS
// keys). DK_DAILY_CAP (a Forge variable) can only lower it, e.g. to 0 to check the
// fallbacks on the site without a paid call. Server only: reads process.env.
export const DAILY_CAP = 50;
export function dailyCap(env = process.env) {
  const v = String(env.DK_DAILY_CAP ?? '');
  return /^\d+$/.test(v) ? Math.min(Number(v), DAILY_CAP) : DAILY_CAP;
}

// The wrapper's and the agent's fixed reason texts, as a code.
export const reasonCode = (reason = '') => (/^daily cap/i.test(reason) ? 'cap' : /^model call timed out/i.test(reason) ? 'timeout' : 'other');

const WHY = {
  cap: "today's AI limit for this site is used up",
  timeout: 'the model took too long',
  other: 'the model was not available, or its answer could not be used',
};
export const whyNoModel = (code) => WHY[code] ?? WHY.other;

// What the manager can do when the agent run ends without finishing. `run` is the view:
// { status, stopCode }.
export function agentFallbackNote(run) {
  if (!run || !['stopped', 'failed'].includes(run.status)) return null;
  const why = run.stopCode === 'cap' ? "Today's AI limit for this site is used up." : run.status === 'failed' ? 'The agent run failed.' : 'The agent stopped before it finished.';
  return `${why} The plan below still works without it: each item has a suggested owner worked out from who touched it, and you can hand items over and write the handover page from there.`;
}

// When the model is not used (#8): the daily cap is reached, or the model call times out
// or fails. The code-built results still work; these lines say so in plain words.

// One cap for every model call in this install (the wrapper and the agent share the KVS
// keys). DK_DAILY_CAP (a Forge variable) lowers it, e.g. to 0 to check the fallbacks on
// the site without a paid call.
export function dailyCap(env = process.env) {
  const n = Number(env.DK_DAILY_CAP);
  return env.DK_DAILY_CAP !== undefined && env.DK_DAILY_CAP !== '' && Number.isInteger(n) && n >= 0 ? n : 50;
}

// Why the handover page was written without AI, from the wrapper's `reason`.
export function whyNoModel(reason = '') {
  if (/daily cap/i.test(reason)) return "today's AI limit for this site is used up";
  if (/timed out/i.test(reason)) return 'the model took too long';
  return 'the model was not available';
}

// What the manager can do when the agent run ends without finishing.
export function agentFallbackNote(run) {
  if (!run || !['stopped', 'failed'].includes(run.status)) return null;
  const why = /daily cap/i.test(run.reason ?? '') ? "Today's AI limit for this site is used up." : run.status === 'failed' ? 'The agent run failed.' : 'The agent stopped before it finished.';
  return `${why} The plan below still works without it: each item has a suggested owner worked out from who touched it, and you can hand items over and write the handover page from there.`;
}

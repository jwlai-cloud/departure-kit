// Live evals (#25, hub #36 and #38): the static web trigger queues a scenario, a 300 s
// consumer runs it against the real model, and the script polls. Results stay in KVS
// under evals:status:<n>. This app's own checks (extraFailures: outcomes, attempts,
// retries) run on every live result, as they did before the move.
import { liveEvalHandlers } from '@codegeist/agent/evals.js';
import { handoverAgent } from '../handover.js';
import { scenarios as golden } from './scenarios.js';
import { extraFailures } from './checks.js';

export const liveChecks = (s) => ({ failures: (r) => extraFailures(s.expect, r.run, r.recording) });

// The shared handler stores costUsd in KVS but doesn't log it, and the CLI can't read KVS:
// one log line per scenario, so a live run's real cost can be summed from `forge logs`.
export function liveEvals({ chat, kvs, queue, scenarios = golden, log = (l) => console.log(JSON.stringify(l)), ...rest }) {
  const h = liveEvalHandlers({ agentConfig: handoverAgent, scenarios, chat, kvs, queue, checks: liveChecks, log, ...rest });
  return {
    trigger: h.trigger,
    async consumer(event) {
      await h.consumer(event);
      const n = event?.body?.evalScenario;
      const s = Number.isInteger(n) ? await kvs.get(`evals:status:${n}`).catch(() => null) : null;
      if (s && s.nonce === event?.body?.nonce) log({ evalCost: n, name: s.name ?? null, state: s.state, costUsd: s.costUsd ?? null, tokensIn: s.usage?.in ?? null, tokensOut: s.usage?.out ?? null });
    },
  };
}

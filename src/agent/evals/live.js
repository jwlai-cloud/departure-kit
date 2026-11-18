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
  const read = async (n) => {
    try {
      return await kvs.get(`evals:status:${n}`);
    } catch (e) {
      log({ evalCost: n, error: `status not read: ${e?.message ?? e}` });
      return null;
    }
  };
  return {
    ...h,
    // Logs only when this delivery ran the scenario: the status was pending for this nonce
    // and now holds a result. A duplicate or stale delivery logs nothing. costUsd null means
    // the result was saved without it (e.g. over the KVS size limit): cost unknown.
    async consumer(event) {
      const n = event?.body?.evalScenario;
      const nonce = event?.body?.nonce;
      const before = Number.isInteger(n) ? await read(n) : null;
      await h.consumer(event);
      if (before?.state !== 'pending' || before.nonce !== nonce) return;
      const s = await read(n);
      if (!s || s.nonce !== nonce || !['pass', 'fail', 'notrun'].includes(s.state)) return;
      log({ evalCost: n, name: s.name ?? null, state: s.state, costUsd: s.costUsd ?? null, tokensIn: s.usage?.in ?? null, tokensOut: s.usage?.out ?? null });
    },
  };
}

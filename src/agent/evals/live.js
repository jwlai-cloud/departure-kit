// Live evals (#25, hub #36 and #38): the static web trigger queues a scenario, a 300 s
// consumer runs it against the real model, and the script polls. Results stay in KVS
// under evals:status:<n>. This app's own checks (extraFailures: outcomes, attempts,
// retries) run on every live result, as they did before the move.
import { liveEvalHandlers } from '@codegeist/agent/evals.js';
import { handoverAgent } from '../handover.js';
import { scenarios as golden } from './scenarios.js';
import { extraFailures } from './checks.js';

export const liveChecks = (s) => ({ failures: (r) => extraFailures(s.expect, r.run, r.recording) });

export const liveEvals = ({ chat, kvs, queue, scenarios = golden, ...rest }) =>
  liveEvalHandlers({ agentConfig: handoverAgent, scenarios, chat, kvs, queue, checks: liveChecks, ...rest });

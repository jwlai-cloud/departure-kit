// The agent config for evals. In replay and live evals the tools' run() is a fixture and
// there is no Forge API, so the real prechecks (which read the plan and Jira) can't run.
// - forScenario(s): each precheck comes from the scenario (`prechecks: { tool: fn }`), or
//   there is none. A refusal-before-approval scenario supplies one built on the same rule.
// - withoutPrechecks: for live evals, where one config serves every scenario. The write
//   fixtures there still apply the rules, after approval.
import { handoverAgent } from '../handover.js';

const swap = (pick) => ({ ...handoverAgent, tools: handoverAgent.tools.map((t) => (t.precheck ? { ...t, precheck: pick(t) } : t)) });
export const forScenario = (s) => swap((t) => s.prechecks?.[t.name]);
export const withoutPrechecks = swap(() => undefined);

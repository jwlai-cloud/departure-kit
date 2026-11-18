// The Handover investigator wired to Forge (#23, #24). Config and tools live in
// handover.js and tools.js, so tests and replay evals load them without Forge.
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import api from '@forge/api';
import { createAgent } from '@codegeist/agent';
import { handoverAgent } from './handover.js';
import { getPlan } from '../store.js';
import { dailyCap } from '../lib/fallback.js';

// The plan's manager decides; nobody does after sign-off. Exported for the wiring tests (#38).
export async function canApproveFor({ run, accountId }) {
  if (!accountId) return false;
  const plan = await getPlan(run.input?.planId);
  if (!plan || plan.signedOff) return false;
  return accountId === plan.managerId;
}

export const agent = createAgent({
  ...handoverAgent,
  chat,
  kvs,
  api,
  queue: new Queue({ key: 'dk-agent' }),
  canApprove: canApproveFor, // the manager only (startAgent is manager-only too)
  dailyCap: dailyCap(),
});

export const agentGoal = (plan) =>
  `Plan the handover for ${plan.leaver.name} (leaverId ${plan.leaver.accountId}). Find what is at risk, propose new owners for risky items, and write the handover page.`;

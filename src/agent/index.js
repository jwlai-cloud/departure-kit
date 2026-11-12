// The Handover investigator wired to Forge (#23, #24). Config and tools live in
// handover.js and tools.js, so tests and replay evals load them without Forge.
import { chat } from '@forge/llm';
import { kvs } from '@forge/kvs';
import { Queue } from '@forge/events';
import api from '@forge/api';
import { createAgent } from '@codegeist/agent';
import { handoverAgent } from './handover.js';
import { getPlan } from '../store.js';

export const agent = createAgent({
  ...handoverAgent,
  chat,
  kvs,
  api,
  queue: new Queue({ key: 'dk-agent' }),
  // The person who started the run, or the plan's manager, may approve or reject.
  canApprove: async ({ run, accountId }) => {
    if (!accountId) return false;
    if (accountId === run.startedBy) return true;
    const plan = await getPlan(run.input?.planId);
    return !!plan && accountId === plan.managerId;
  },
  dailyCap: 50,
});

export const agentGoal = (plan) =>
  `Plan the handover for ${plan.leaver.name} (leaverId ${plan.leaver.accountId}). Find what is at risk, propose new owners for risky items, and write the handover page.`;

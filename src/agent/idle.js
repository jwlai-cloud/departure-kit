// Idle work (#52). Rules decide, not the model: a Jira work item nobody but the leaver
// worked on, with no update for more than IDLE_DAYS, is closed rather than handed over.
// The Sprint 2 live eval showed the model reassigning such an item when the rule lived
// only in the prompt.
import { ruleError } from './workload.js';

export const IDLE_DAYS = 90;
const DAY = 86_400_000;

// -> days since the last update, or null if unknown.
export const daysIdle = (updated, now = Date.now()) => {
  const t = Date.parse(updated ?? '');
  return Number.isFinite(t) ? Math.floor((now - t) / DAY) : null;
};

// Idle: no update for more than IDLE_DAYS, and nobody but the leaver worked on it.
export function isIdle({ updated, others }, now = Date.now()) {
  const d = daysIdle(updated, now);
  return d !== null && d > IDLE_DAYS && others === 0;
}

// Throws if the item should be closed, not handed over.
export function mustNotBeIdle(key, { updated, others }, now = Date.now()) {
  if (isIdle({ updated, others }, now)) {
    throw ruleError(`${key} has had no update for ${daysIdle(updated, now)} days (more than ${IDLE_DAYS}) and nobody else worked on it, so it is not handed over. Record close_candidate and use propose_checklist_task with close: true.`);
  }
}

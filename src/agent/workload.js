// Who may take over work (#53). Rules decide, not the model: a person with more than
// OVERLOAD_AT open Jira work items is overloaded, and no tool makes them an owner. The
// Sprint 2 live eval showed the model picking "the less loaded" of two overloaded people
// when the limit lived only in the prompt.
export const OVERLOAD_AT = 25;

export const isOverloaded = (openCount) => Number.isFinite(openCount) && openCount > OVERLOAD_AT;

// One person's open, assigned work items (approximate), or null if Jira can't say.
export async function openCount(jiraCall, accountId) {
  try {
    const r = await jiraCall(accountId);
    return Number.isFinite(r?.count) ? r.count : null;
  } catch {
    return null;
  }
}

// Throws if the person may not take over more work. An unknown count is refused too:
// the rule can't be checked, so a person decides by hand.
// Rule refusals carry rule: true, so a precheck can return their text and nothing else.
export const ruleError = (message) => Object.assign(new Error(message), { rule: true });

export function mustFit(openCount, who) {
  if (openCount === null) throw ruleError(`Could not count ${who}'s open work items, so the workload rule can't be checked. Leave this item to the manager with propose_checklist_task.`);
  if (isOverloaded(openCount)) throw ruleError(`${who} has ${openCount} open work items (more than ${OVERLOAD_AT} counts as overloaded), so they can't take this over. Pick someone else, or record no_owner and leave it to the manager with propose_checklist_task.`);
}

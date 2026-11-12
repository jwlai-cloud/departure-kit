// Who may open or change a handover plan. Pure, so it is tested without Forge.
// A plan lists a person's work as its manager could see it, so access is narrow:
// - the plan's manager (who started it, or who claimed a request-started plan),
// - a Jira admin,
// - for a request-started plan nobody has claimed yet: the request's reporter, to claim it.
// -> 'manager' | 'admin' | 'claim' | null
export function planAccess(plan, accountId, isAdmin) {
  if (!plan || !accountId) return null;
  if (plan.managerId && plan.managerId === accountId) return 'manager';
  if (isAdmin) return 'admin';
  if (!plan.managerId && plan.reporterId && plan.reporterId === accountId) return 'claim';
  return null;
}

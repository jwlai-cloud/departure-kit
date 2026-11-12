// Who may open or change a handover plan. Pure, so it is tested without Forge.
// A plan lists a person's work as its manager could see it, so access is narrow.

// -> 'manager' | 'admin' | 'claim' | null
// - manager: the plan's manager (who started it, or who claimed a request-started plan)
// - admin: a Jira admin
// - claim: the reporter of a request-started plan nobody has claimed yet
export function planAccess(plan, accountId, isAdmin) {
  if (!plan || !accountId) return null;
  if (plan.managerId && plan.managerId === accountId) return 'manager';
  if (isAdmin) return 'admin';
  if (!plan.managerId && plan.reporterId && plan.reporterId === accountId) return 'claim';
  return null;
}

// What each role may do. Everything that reads with the caller's access and saves the
// result into the plan, or acts on it, is the manager's alone: an admin would otherwise
// fill another manager's plan with what the admin can see. An unclaimed plan can be
// claimed (by mapping it) by its reporter or an admin; until then it can only be viewed.
// action: 'view' | 'claim' | 'act'
export function mayDo(role, action, plan) {
  if (!role) return false;
  if (action === 'view') return true;
  if (action === 'claim') return !plan.managerId && (role === 'claim' || role === 'admin');
  if (action === 'act') return role === 'manager';
  return false;
}

// The plan list: each person sees the plans they manage or may claim; admins see all.
export const listedFor = (entry, accountId, isAdmin) =>
  isAdmin || entry.managerId === accountId || (!entry.managerId && entry.reporterId === accountId);

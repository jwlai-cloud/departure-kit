// Readable text for the agent's tool calls in the timeline and on approval cards (Fable S3):
// names and titles from the plan, not raw JSON arguments. The shared timeline renders
// JSON.stringify(args), so the view passes this text in place of args.
const clip = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));

function nameOf(plan, accountId) {
  if (!accountId) return 'someone not named';
  for (const i of plan?.items ?? []) for (const p of [i.decision, i.suggestion, ...(i.alternatives ?? []), ...(i.contributors ?? [])]) if (p && p.accountId === accountId && p.name) return p.name;
  if (plan?.leaver?.accountId === accountId) return plan.leaver.name;
  return (plan?.teammates ?? []).find((t) => t.accountId === accountId)?.name ?? 'someone not in this plan';
}
const itemOf = (plan, a) => plan?.items?.find((i) => (a.key && i.kind === 'jira' && i.key === a.key) || (a.pageId && i.kind === 'page' && i.pageId === a.pageId) || (a.ref && (i.key === a.ref || i.pageId === a.ref)) || (a.itemId && i.id === a.itemId));
const title = (plan, a) => clip(itemOf(plan, a)?.title ?? a.key ?? a.pageId ?? a.ref ?? 'an item', 80);

// -> one line, or null to keep the runtime's own text.
export function describeCall(tool, args, plan) {
  const a = args ?? {};
  switch (tool) {
    case 'reassign_work_item': return `Reassign ${title(plan, a)} to ${nameOf(plan, a.accountId)}`;
    case 'change_page_owner': return `Make ${nameOf(plan, a.accountId)} the owner of ${title(plan, a)}`;
    case 'propose_checklist_task': return `${a.close ? 'Close rather than hand over' : 'Leave to the manager'}: ${title(plan, a)}. Reason: ${clip(a.reason, 200)}`;
    case 'write_handover_page': return `Write the handover page: summary and ${(a.questions ?? []).length} questions for ${plan?.leaver?.name ?? 'the leaver'}`;
    case 'comment_on_request': return `Public comment on the departure request (emails the requester): "${clip(a.body, 2000)}"`;
    case 'resolve_request': return 'Resolve the departure request';
    case 'walk_person_graph': return `Everything ${nameOf(plan, a.accountId)} owns`;
    case 'get_work_item': case 'get_page': case 'who_touched': return title(plan, a);
    case 'recent_activity': return `What ${nameOf(plan, a.accountId)} changed in the last ${a.days ?? 90} days`;
    case 'candidate_workload': return `Workload of ${(a.accountIds ?? []).map((id) => nameOf(plan, id)).join(', ')}`;
    case 'record_outcome': return `${title(plan, a)}: ${a.outcome}`;
    default: return null;
  }
}

// The timeline rows and pending cards from the runtime, with readable text.
export function readableView(view, plan) {
  const ROW = /^(?:Proposed|Looked at|Changed:) ([a-z_]+)$/;
  const rows = (view.rows ?? []).map((r) => {
    // "assignee is <accountId>" from a read-back: name the person.
    if (r.label === 'Read back') return { ...r, text: String(r.text ?? '').replace(/^(assignee|owner) is ([A-Za-z0-9:_-]+)$/, (_, what, id) => `${what} is ${nameOf(plan, id)}`) };
    const tool = ROW.exec(r.label ?? '')?.[1];
    if (!tool) return r;
    let args;
    try {
      args = JSON.parse(r.text);
    } catch {
      return r;
    }
    const text = describeCall(tool, args, plan);
    return text ? { ...r, text } : r;
  });
  const pending = (view.pending ?? []).map((p) => {
    const text = describeCall(p.tool, p.args, plan);
    return text ? { ...p, rawArgs: p.args, args: text } : p;
  });
  return { ...view, rows, pending };
}

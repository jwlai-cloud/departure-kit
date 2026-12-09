// Readable text for the agent's tool calls in the timeline and on approval cards (Fable S3):
// names and titles from the plan, not raw JSON arguments. The shared timeline renders
// JSON.stringify(args), so the view passes this text in place of args.
const clip = (s, n) => (String(s ?? '').length > n ? `${String(s).slice(0, n - 1)}…` : String(s ?? ''));

// Every person the plan names: accountId -> display name.
function people(plan) {
  const out = new Map();
  const add = (p) => p?.accountId && p.name && !out.has(p.accountId) && out.set(p.accountId, String(p.name));
  for (const i of plan?.items ?? []) for (const p of [i.decision, i.suggestion, ...(i.alternatives ?? []), ...(i.contributors ?? [])]) add(p);
  add(plan?.leaver);
  for (const t of plan?.teammates ?? []) add(t);
  return out;
}

// A display name isn't unique: when two people in the plan share one, the card adds the
// end of the account ID, so the manager can tell who the change is for.
function nameOf(plan, accountId) {
  if (!accountId) return 'someone not named';
  const all = people(plan);
  const name = all.get(accountId);
  if (!name) return 'someone not in this plan';
  const twins = [...all.entries()].filter(([id, n]) => n === name && id !== accountId).length;
  return twins ? `${name} (account …${String(accountId).slice(-6)})` : name;
}
const itemOf = (plan, a) => plan?.items?.find((i) => (a.key && i.kind === 'jira' && i.key === a.key) || (a.pageId && i.kind === 'page' && i.pageId === a.pageId) || (a.ref && (i.key === a.ref || i.pageId === a.ref)) || (a.itemId && i.id === a.itemId));
const title = (plan, a) => clip(itemOf(plan, a)?.title ?? a.key ?? a.pageId ?? a.ref ?? 'an item', 80);

// -> one line, or null to keep the runtime's own text.
export function describeCall(tool, args, plan) {
  const a = args ?? {};
  switch (tool) {
    case 'reassign_work_item': return `Reassign ${title(plan, a)} to ${nameOf(plan, a.accountId)}`;
    case 'change_page_owner': return `Make ${nameOf(plan, a.accountId)} the owner of ${title(plan, a)}`;
    case 'propose_checklist_task': return `${a.close ? 'Close rather than hand over' : 'Leave to the manager'}: ${title(plan, a)}. Reason: ${clip(a.reason, 300)}`;
    case 'write_handover_page': {
      // The whole content the page gets from the agent: the manager approves what is written.
      const qs = (a.questions ?? []).map((q, k) => `${k + 1}) ${title(plan, { itemId: q.itemId })}: ${clip(q.question, 300)}`).join(' ');
      return `Write the handover page. Summary: "${clip(a.summary, 2000)}"${qs ? ` Questions for ${plan?.leaver?.name ?? 'the leaver'}: ${qs}` : ''}`;
    }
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
    return text ? { ...p, args: text } : p;
  });
  return { ...view, rows, pending };
}

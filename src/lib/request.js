// Who is leaving, from an "Employee departure" request (ADR 0003).
// An @mention in the description wins (the first one), even over a "Leaver:" line: a request
// that mentions someone else first gets that person, or no leaver if the mention is not a
// valid active account. Otherwise the name after "Leaver:" (description)
// or "Departure:" (summary) is looked up in Jira's user search.

function mentions(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'mention' && node.attrs?.id) out.push({ accountId: node.attrs.id, name: String(node.attrs.text ?? '').replace(/^@/, '') });
  for (const c of node.content ?? []) mentions(c, out);
  return out;
}

function adfText(node) {
  if (!node || typeof node !== 'object') return typeof node === 'string' ? node : '';
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'mention') return String(node.attrs?.text ?? '');
  const inner = (node.content ?? []).map(adfText).join('');
  return ['paragraph', 'heading', 'listItem'].includes(node.type) ? `${inner}\n` : inner;
}

// An Atlassian account ID: what may go into JQL and CQL. The mention text is never trusted:
// the name shown comes from Jira's own user record.
export const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;

// -> { accountId } | { name } | null
export function leaverFromRequest({ summary, description }) {
  const m = mentions(description)[0];
  if (m) return { accountId: m.accountId, name: m.name };
  const text = typeof description === 'string' ? description : adfText(description);
  const fromText = /leaver\s*:\s*([^\n]+)/i.exec(text)?.[1] ?? /departure\s*[:\-–]\s*(.+)$/i.exec(summary ?? '')?.[1];
  const name = fromText?.replace(/[.,;]+$/, '').trim();
  return name ? { name } : null;
}

export const DEPARTURE_REQUEST_TYPE = 'Employee departure';

// Among existing request types, one the app can raise with just a summary (and maybe a
// description): leaving-related names first, then anything generic. -> { id, name } | null
export function pickRequestType(types) {
  const ok = types.filter((t) => t.required.every((f) => f === 'summary' || f === 'description'));
  const score = (t) => (/offboard|depart|leav|exit/i.test(t.name) ? 3 : /transfer|change|question|general|ask/i.test(t.name) ? 2 : /email/i.test(t.name) ? 0 : 1);
  return ok.sort((a, b) => score(b) - score(a))[0] ?? null;
}

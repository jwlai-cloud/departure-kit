// Who is leaving, from an "Employee departure" request (ADR 0003).
// An @mention in the description wins. Otherwise the name after "Leaver:" (description)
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

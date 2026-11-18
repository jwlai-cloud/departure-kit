// The handover page. The model writes only the summary and the questions for the
// leaver (shared ADR 0004: Opus 5 for long text judges read). Every table is built
// by code from the plan, so links, owners and statuses are always the real ones.
import { answerFor } from '../interview.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const KIND = { jira: 'Work item', page: 'Page', goal: 'Goal', project: 'Project', team: 'Team' };

export const HANDOVER_SYSTEM = `You write the summary of a work handover for a manager whose team member is leaving.
You get the person's name and a JSON list of the work they own, ranked by risk. Items marked onlyYou have no other contributor.
Return JSON only: {"summary": string, "questions": [{"itemId": string, "question": string}]}.
- summary: 3 to 5 plain sentences. Say how much there is, what is most at risk and why, and what the manager should do first. Use only facts from the list. No praise, no filler.
- questions: one short question to ask the leaver for each onlyYou item (at most 8), about what only they know: where things are, who to call, what is half done.
- Use the itemId values exactly as given. Never invent items, people, dates or links.`;

export function handoverUser(plan) {
  const items = plan.items.slice(0, 40).map((i) => ({
    itemId: i.id,
    kind: KIND[i.kind],
    title: i.title,
    status: i.jiraStatus || i.pageStatus || undefined, // the item's own status in Jira or Confluence
    handover: i.status === 'done' ? 'handed over' : i.status === 'failed' ? 'failed' : 'open',
    due: i.dueDate || undefined,
    risk: i.risk.level,
    onlyYou: i.risk.onlyYou || undefined,
    reasons: i.risk.reasons,
    newOwner: i.decision?.name ?? i.suggestion?.name ?? undefined,
  }));
  return `Leaver: ${plan.leaver.name}\nWork (JSON):\n${JSON.stringify(items)}`;
}

export function validateHandover(v, plan) {
  const ids = new Set(plan.items.map((i) => i.id));
  if (typeof v?.summary !== 'string' || v.summary.trim().length < 20) throw new Error('summary missing');
  const questions = (Array.isArray(v.questions) ? v.questions : [])
    .filter((q) => ids.has(q?.itemId) && typeof q.question === 'string' && q.question.trim())
    .slice(0, 8)
    .map((q) => ({ itemId: q.itemId, question: q.question.trim().slice(0, 300) }));
  return { summary: v.summary.trim().slice(0, 2000), questions };
}

export function fallbackHandover(plan) {
  const only = plan.items.filter((i) => i.risk.onlyYou);
  const high = plan.items.filter((i) => i.risk.level === 'high').length;
  return {
    summary: `${plan.leaver.name} owns ${plan.items.length} items. ${high} are high risk and ${only.length} have no other contributor. Hand over the items with no other contributor first, and ask ${plan.leaver.name} to write down what only they know about each.`,
    questions: only.slice(0, 8).map((i) => ({ itemId: i.id, question: `What does the next owner of "${i.title}" need to know that is not written down?` })),
  };
}

const owner = (i) => i.decision?.name ?? i.suggestion?.name ?? '';
const state = (i) => (i.status === 'done' ? 'Done' : i.status === 'failed' ? `Failed: ${i.note ?? ''}` : 'Open');

// Confluence storage format.
export function handoverStorage(plan, { summary, questions }) {
  const row = (cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
  const head = (cells) => `<tr>${cells.map((c) => `<th>${c}</th>`).join('')}</tr>`;
  const link = (i) => (i.url ? `<a href="${esc(i.url)}">${esc(i.title)}</a>` : esc(i.title));
  const only = plan.items.filter((i) => i.risk.onlyYou);
  return [
    `<p><em>Written by Departure Kit on ${esc(new Date().toISOString().slice(0, 10))}${plan.requestKey ? ` for request ${esc(plan.requestKey)}` : ''}. The summary is AI-written; the tables come from Jira, Confluence and the Teamwork Graph.</em></p>`,
    `<h2>Summary</h2><p>${esc(summary)}</p>`,
    `<h2>Only ${esc(plan.leaver.name)} has worked on these</h2>`,
    only.length
      ? `<table><tbody>${head(['Item', 'New owner', 'Question for ' + esc(plan.leaver.name), 'Answer'])}${only
          .map((i) => {
            const q = questions.find((x) => x.itemId === i.id);
            const a = q ? answerFor(plan, q) : null;
            return row([link(i), esc(owner(i)), esc(q?.question ?? ''), a ? `${esc(a.text)}${a.byManager ? ' <em>(written down by the manager)</em>' : ''}` : '']);
          })
          .join('')}</tbody></table>`
      : `<p>None.</p>`,
    `<h2>All work, by risk</h2>`,
    `<table><tbody>${head(['Risk', 'Type', 'Item', 'Why', 'New owner', 'Handover'])}${plan.items
      .map((i) => row([esc(i.risk.level), esc(KIND[i.kind]), link(i), esc(i.risk.reasons.join('; ')), esc(owner(i)), esc(state(i))]))
      .join('')}</tbody></table>`,
    `<h2>Where this list came from</h2><ul>${Object.entries(plan.sources ?? {})
      .map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`)
      .join('')}</ul>`,
    `<h2>Sign-off</h2><p>${plan.signedOff ? `Signed off by ${esc(plan.signedOff.name)} on ${esc(plan.signedOff.at.slice(0, 10))}.` : 'Not signed off yet.'}</p>`,
  ].join('');
}

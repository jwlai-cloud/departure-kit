// The leaver interview (#9): a Rovo agent asks the leaver the questions the handover page
// raised, and records each answer. Rules decide who may answer; Rovo asks the person to
// confirm each record_answer (a CREATE action); every answer is stored with who and when.
// Pure apart from the deps passed in, so it is tested without Forge.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ITEM = /^(jira|page):[0-9]{1,20}$/;
export const ANSWER_MAX = 2000;

// The leaver answers for themself; the manager may type answers they got in a call. The
// leaver only once a manager has claimed the plan: a request-started plan finds the leaver
// by a name in the request text, and the manager confirms it by mapping the plan.
export const mayAnswer = (plan, accountId) =>
  !!accountId && !!plan && (plan.managerId === accountId || (!!plan.managerId && plan.leaver?.accountId === accountId));

// An answer belongs to the question it answered: if the handover page is written again
// with a different question for the item, the old answer is not shown under it.
export const answerFor = (plan, q) => {
  const a = plan.answers?.[q.itemId];
  return a && (a.question === undefined || a.question === q.question) ? a : null;
};

// Control characters that Confluence storage format rejects.
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

export function interviewOf(plan) {
  const title = (id) => plan.items.find((i) => i.id === id)?.title ?? id;
  return {
    planId: plan.id,
    leaver: plan.leaver.name,
    requestKey: plan.requestKey || undefined,
    signedOff: !!plan.signedOff,
    questions: (plan.handover?.questions ?? []).map((q) => ({ itemId: q.itemId, item: title(q.itemId), question: q.question, answer: answerFor(plan, q)?.text ?? null })),
  };
}

// Interviews this person may answer: plans where they are the leaver or the manager, with
// questions, not signed off. Newest first, at most 5. `requestKey` narrows to one request.
export async function listInterviews({ listPlans, getPlan, withMarks }, accountId, { requestKey } = {}) {
  if (!accountId) return [];
  const out = [];
  for (const e of await listPlans()) {
    if (requestKey && e.requestKey !== requestKey) continue;
    // The index has the manager and the leaver: skip plans that can't be this person's.
    if ('leaverId' in e && e.managerId !== accountId && e.leaverId !== accountId) continue;
    const plan = await getPlan(e.id);
    if (!mayAnswer(plan, accountId) || plan.signedOff || !plan.handover?.questions?.length) continue;
    out.push(interviewOf(await withMarks(plan)));
    if (out.length >= 5) break;
  }
  return out;
}

// One audit line per saved answer: who, plan, item, when. Never the answer text.
const audit = (l) => console.log(JSON.stringify(l));

export async function recordAnswer({ getPlan, setAnswer, log = audit }, accountId, { planId, itemId, answer }) {
  if (!UUID.test(String(planId))) throw new Error('Give the planId from get_interview.');
  if (!ITEM.test(String(itemId))) throw new Error('Give the itemId from get_interview, e.g. jira:10001.');
  const text = String(answer ?? '').replace(CONTROL, '').trim();
  if (text.length < 2) throw new Error('The answer is empty.');
  if (text.length > ANSWER_MAX) throw new Error(`Keep the answer under ${ANSWER_MAX} characters.`);
  const plan = await getPlan(planId);
  if (!mayAnswer(plan, accountId)) throw new Error('Only the person who is leaving, or their manager, can answer for this handover.');
  if (plan.signedOff) throw new Error('This handover is signed off; answers are closed.');
  const q = plan.handover?.questions?.find((x) => x.itemId === itemId);
  if (!q) throw new Error('There is no question for that item.');
  const saved = { text, by: accountId, byManager: accountId !== plan.leaver?.accountId, question: q.question, at: new Date().toISOString() };
  await setAnswer(planId, itemId, saved);
  try {
    log({ audit: 'interview_answer_saved', by: accountId, byManager: saved.byManager, planId, itemId, at: saved.at });
  } catch {
    // The answer is saved; a logging failure must not make the person answer again.
  }
  return { planId, itemId, saved: true, at: saved.at, pageWillUpdate: !!plan.handover?.pageId };
}

// The leaver interview rules (#9).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mayAnswer, interviewOf, listInterviews, recordAnswer, ANSWER_MAX } from './interview.js';
import { handoverStorage } from './lib/handover.js';

const ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const plan = (extra = {}) => ({
  id: ID,
  leaver: { accountId: 'ada', name: 'Ada' },
  managerId: 'mo',
  requestKey: 'HR-7',
  items: [{ id: 'jira:1', kind: 'jira', key: 'DKD-1', title: 'DKD-1 Renew the TLS certificate', risk: { level: 'high', onlyYou: true, reasons: ['No one else'] } }],
  handover: { pageId: '500', summary: 'S', questions: [{ itemId: 'jira:1', question: 'Where is the renewal runbook?' }] },
  ...extra,
});

function deps(p) {
  const saved = {};
  return {
    saved,
    getPlan: async (id) => (id === p.id ? p : null),
    listPlans: async () => [{ id: p.id, requestKey: p.requestKey }],
    withMarks: async (x) => ({ ...x, answers: Object.fromEntries(Object.entries(saved).map(([k, v]) => [k.split('|')[1], v])) }),
    setAnswer: async (planId, itemId, a) => (saved[`${planId}|${itemId}`] = a),
  };
}

test('only the leaver or the manager may answer', () => {
  assert.equal(mayAnswer(plan(), 'ada'), true);
  assert.equal(mayAnswer(plan(), 'mo'), true);
  assert.equal(mayAnswer(plan(), 'root'), false); // a Jira admin is not part of this handover
  assert.equal(mayAnswer(plan(), undefined), false);
  assert.equal(mayAnswer(null, 'ada'), false);
});

test('the interview lists each question with its item and any answer', () => {
  const i = interviewOf({ ...plan(), answers: { 'jira:1': { text: 'In the ops space.' } } });
  assert.deepEqual(i.questions, [{ itemId: 'jira:1', item: 'DKD-1 Renew the TLS certificate', question: 'Where is the renewal runbook?', answer: 'In the ops space.' }]);
  assert.equal(i.requestKey, 'HR-7');
});

test('listInterviews: the leaver and the manager see it; others, signed-off plans and plans without questions do not', async () => {
  assert.equal((await listInterviews(deps(plan()), 'ada')).length, 1);
  assert.equal((await listInterviews(deps(plan()), 'mo', { requestKey: 'HR-7' })).length, 1);
  assert.equal((await listInterviews(deps(plan()), 'mo', { requestKey: 'HR-8' })).length, 0);
  assert.equal((await listInterviews(deps(plan()), 'root')).length, 0);
  assert.equal((await listInterviews(deps(plan({ signedOff: { at: 'x' } })), 'ada')).length, 0);
  assert.equal((await listInterviews(deps(plan({ handover: {} })), 'ada')).length, 0);
});

test('recordAnswer saves who answered and when, then the answer shows on the page', async () => {
  const d = deps(plan());
  const r = await recordAnswer(d, 'ada', { planId: ID, itemId: 'jira:1', answer: '  In the ops space, page "TLS renewal".  ' });
  assert.equal(r.saved, true);
  assert.equal(r.pageWillUpdate, true);
  const a = d.saved[`${ID}|jira:1`];
  assert.equal(a.text, 'In the ops space, page "TLS renewal".');
  assert.equal(a.by, 'ada');
  const html = handoverStorage(await d.withMarks(plan()), plan().handover);
  assert.match(html, /In the ops space, page &quot;TLS renewal&quot;\./); // escaped
});

test('recordAnswer refuses outsiders, signed-off plans, unknown items and bad input, and saves nothing', async () => {
  const cases = [
    [plan(), 'root', { planId: ID, itemId: 'jira:1', answer: 'x y' }, /Only the person who is leaving/],
    [plan({ signedOff: { at: 'x' } }), 'ada', { planId: ID, itemId: 'jira:1', answer: 'x y' }, /signed off/],
    [plan(), 'ada', { planId: ID, itemId: 'jira:2', answer: 'x y' }, /no question for that item/],
    [plan(), 'ada', { planId: 'nope', itemId: 'jira:1', answer: 'x y' }, /planId/],
    [plan(), 'ada', { planId: ID, itemId: 'jira:1; drop', answer: 'x y' }, /itemId/],
    [plan(), 'ada', { planId: ID, itemId: 'jira:1', answer: ' ' }, /empty/],
    [plan(), 'ada', { planId: ID, itemId: 'jira:1', answer: 'x'.repeat(ANSWER_MAX + 1) }, /under 2000/],
  ];
  for (const [p, who, args, re] of cases) {
    const d = deps(p);
    await assert.rejects(recordAnswer(d, who, args), re);
    assert.deepEqual(d.saved, {});
  }
});

test('an answer with markup is escaped on the page', () => {
  const html = handoverStorage({ ...plan(), answers: { 'jira:1': { text: '<script>x</script>' } } }, plan().handover);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('review fixes: unclaimed plans, control characters, manager answers, changed questions', async () => {
  // The leaver can't answer until a manager has claimed (and so confirmed) the plan.
  assert.equal(mayAnswer(plan({ managerId: undefined }), 'ada'), false);
  // Control characters Confluence rejects are stripped.
  const d = deps(plan());
  await recordAnswer(d, 'ada', { planId: ID, itemId: 'jira:1', answer: 'ok\u0000\u0008 fine' });
  assert.equal(d.saved[`${ID}|jira:1`].text, 'ok fine');
  assert.equal(d.saved[`${ID}|jira:1`].byManager, false);
  // The manager's answers are marked on the page.
  const m = deps(plan());
  await recordAnswer(m, 'mo', { planId: ID, itemId: 'jira:1', answer: 'From the call: ops space.' });
  assert.match(handoverStorage(await m.withMarks(plan()), plan().handover), /From the call: ops space\. <em>\(written down by the manager\)<\/em>/);
  // An answer to an old question is not shown under a new one.
  const changed = { ...plan(), handover: { ...plan().handover, questions: [{ itemId: 'jira:1', question: 'A new question?' }] } };
  const withOld = await m.withMarks(changed);
  assert.equal(interviewOf(withOld).questions[0].answer, null);
  assert.doesNotMatch(handoverStorage(withOld, changed.handover), /From the call/);
});

test('listInterviews skips index entries that are not this person\'s, without reading the plan', async () => {
  let reads = 0;
  const d = deps(plan());
  const base = d.getPlan;
  const r = await listInterviews({ ...d, getPlan: async (id) => (reads++, base(id)), listPlans: async () => [{ id: ID, managerId: 'mo', leaverId: 'ada' }] }, 'stranger');
  assert.deepEqual(r, []);
  assert.equal(reads, 0);
});

test('each saved answer logs one audit line: who, plan, item, when, and never the answer text', async () => {
  const lines = [];
  const d = deps(plan());
  await recordAnswer({ ...d, log: (l) => lines.push(l) }, 'ada', { planId: ID, itemId: 'jira:1', answer: 'The secret is in the vault.' });
  assert.equal(lines.length, 1);
  assert.deepEqual(Object.keys(lines[0]).sort(), ['at', 'audit', 'by', 'byManager', 'itemId', 'planId']);
  assert.equal(lines[0].by, 'ada');
  assert.equal(lines[0].planId, ID);
  assert.equal(lines[0].itemId, 'jira:1');
  assert.doesNotMatch(JSON.stringify(lines), /vault/);
  // A refused answer, or one storage failed to save, logs nothing.
  await assert.rejects(recordAnswer({ ...d, log: (l) => lines.push(l) }, 'root', { planId: ID, itemId: 'jira:1', answer: 'x y' }), /Only the person/);
  await assert.rejects(recordAnswer({ ...d, setAnswer: async () => { throw new Error('kvs down'); }, log: (l) => lines.push(l) }, 'ada', { planId: ID, itemId: 'jira:1', answer: 'x y' }), /kvs down/);
  assert.equal(lines.length, 1);
  // A logger that throws doesn't fail a saved answer.
  const r = await recordAnswer({ ...d, log: () => { throw new Error('log down'); } }, 'ada', { planId: ID, itemId: 'jira:1', answer: 'Again.' });
  assert.equal(r.saved, true);
});

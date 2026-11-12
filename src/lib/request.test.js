import test from 'node:test';
import assert from 'node:assert/strict';
import { leaverFromRequest } from './request.js';
import { validateHandover, fallbackHandover, handoverStorage } from './handover.js';

const p = (...content) => ({ type: 'paragraph', content });

test('leaver from an @mention in the description', () => {
  const description = { type: 'doc', content: [p({ type: 'text', text: 'Leaving on Friday: ' }, { type: 'mention', attrs: { id: 'acc-1', text: '@Sam Lee' } })] };
  assert.deepEqual(leaverFromRequest({ summary: 'x', description }), { accountId: 'acc-1', name: 'Sam Lee' });
});

test('leaver from "Leaver:" text or the summary', () => {
  const description = { type: 'doc', content: [p({ type: 'text', text: 'Last day 5 Dec.' }), p({ type: 'text', text: 'Leaver: Sam Lee.' })] };
  assert.deepEqual(leaverFromRequest({ summary: 'Offboarding', description }), { name: 'Sam Lee' });
  assert.deepEqual(leaverFromRequest({ summary: 'Departure: Ana Ruiz', description: null }), { name: 'Ana Ruiz' });
  assert.deepEqual(leaverFromRequest({ summary: 'Leaver: Raj', description: 'Leaver: Raj K' }), { name: 'Raj K' });
  assert.equal(leaverFromRequest({ summary: 'Laptop broken', description: null }), null);
});

const plan = {
  leaver: { name: 'Sam <b>' },
  requestKey: 'HR-1',
  sources: { jira: 'Teamwork Graph' },
  items: [
    { id: 'jira:1', kind: 'jira', title: 'HR-9 Fix <x>', url: 'https://s/browse/HR-9', risk: { level: 'high', onlyYou: true, reasons: ['No one else has worked on this'] }, suggestion: { name: 'Ana' }, status: 'done' },
    { id: 'page:2', kind: 'page', title: 'Runbook', url: '', risk: { level: 'low', onlyYou: false, reasons: [] } },
  ],
};

test('validateHandover keeps only questions for real items', () => {
  const v = validateHandover({ summary: 'Sam owns two items, one high risk.', questions: [{ itemId: 'jira:1', question: 'Where is the config?' }, { itemId: 'made-up', question: 'x' }] }, plan);
  assert.deepEqual(v.questions, [{ itemId: 'jira:1', question: 'Where is the config?' }]);
  assert.throws(() => validateHandover({ summary: '' }, plan));
});

test('fallback asks about each only-you item', () => {
  const f = fallbackHandover(plan);
  assert.equal(f.questions.length, 1);
  assert.match(f.summary, /2 items. 1 are high risk and 1 have no other contributor/);
});

test('handover page escapes text and links real items', () => {
  const html = handoverStorage(plan, fallbackHandover(plan));
  assert.ok(html.includes('<a href="https://s/browse/HR-9">HR-9 Fix &lt;x&gt;</a>'));
  assert.ok(html.includes('Only Sam &lt;b&gt; has worked on these'));
  assert.ok(!html.includes('<b>'));
  assert.ok(html.includes('<td>Done</td>'));
});

import { pickRequestType } from './request.js';
test('pickRequestType: only types raisable with a summary; leaving-related names first', () => {
  const types = [
    { id: '1', name: 'Employee offboarding', required: ['summary', 'customfield_10137', 'customfield_10059'] },
    { id: '2', name: 'Emailed request', required: ['summary'] },
    { id: '3', name: 'Questions for HR', required: ['summary'] },
    { id: '4', name: 'Employee Transfer', required: ['summary', 'description'] },
  ];
  assert.equal(pickRequestType(types).id, '3');
  assert.equal(pickRequestType([...types, { id: '5', name: 'Leaver notice', required: ['summary'] }]).id, '5');
  assert.equal(pickRequestType([{ id: '1', name: 'X', required: ['summary', 'customfield_1'] }]), null);
});

import { handoverUser as hu } from './handover.js';
test('handover prompt keeps the Jira status apart from the handover state', () => {
  const plan = { leaver: { name: 'Sam' }, items: [{ id: 'jira:1', kind: 'jira', title: 'DKD-1', jiraStatus: 'In Progress', status: 'done', risk: { level: 'high', onlyYou: true, reasons: [] }, decision: { name: 'Cassi' } }] };
  const item = JSON.parse(hu(plan).split('\n').slice(2).join('\n'))[0];
  assert.equal(item.status, 'In Progress');
  assert.equal(item.handover, 'handed over');
});

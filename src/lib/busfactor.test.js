import test from 'node:test';
import assert from 'node:assert/strict';
import { busFactor } from './busfactor.js';

const NOW = new Date('2026-12-09T00:00:00Z');
const item = (key, assignee, extra = {}) => ({ id: `jira:${key}`, kind: 'jira', key, title: key, url: `https://s/browse/${key}`, assignee, contributors: [], contributorsKnown: true, ...extra });
const ada = { accountId: 'ada', name: 'Ada' };
const raj = { accountId: 'raj', name: 'Raj' };
const tia = { accountId: 'tia', name: 'Tia' };

test('people are ranked by work only they touched, then work at risk, then open items', () => {
  const r = busFactor([
    item('A-1', ada), // only Ada
    item('A-2', ada, { priority: 'Highest' }), // only Ada, high
    item('R-1', raj, { contributors: [ada] }), // Ada touched it too
    item('R-2', raj, { contributors: [tia] }),
    item('R-3', raj, { contributors: [tia] }),
    item('T-1', tia, { contributors: [raj], priority: 'Highest', dueDate: '2026-12-10' }),
  ], NOW);
  assert.deepEqual(r.map((p) => p.accountId), ['ada', 'tia', 'raj']);
  assert.deepEqual(r[0], { accountId: 'ada', name: 'Ada', open: 2, onlyThem: 2, atRisk: 2, top: r[0].top });
  assert.equal(r[0].top[0].key, 'A-2'); // the riskiest first
  assert.equal(r[2].onlyThem, 0);
});

test('unassigned work is left out; an incomplete contributor list never counts as only them', () => {
  const r = busFactor([item('X-1', null), item('X-2', ada, { contributorsKnown: false })], NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].onlyThem, 0);
  assert.equal(r[0].open, 1);
});

test('the assignee themself as reporter or commenter does not count as someone else', () => {
  const r = busFactor([item('A-1', ada, { contributors: [ada] })], NOW);
  assert.equal(r[0].onlyThem, 1);
});

test('top lists at most 3 items', () => {
  const r = busFactor([1, 2, 3, 4].map((n) => item(`A-${n}`, ada)), NOW);
  assert.equal(r[0].top.length, 3);
});

test('ties break by name; top is ordered by risk', () => {
  const r = busFactor([item('Z-1', { accountId: 'zed', name: 'Zed' }), item('B-1', { accountId: 'bea', name: 'Bea' })], NOW);
  assert.deepEqual(r.map((p) => p.name), ['Bea', 'Zed']);
  const t = busFactor([item('A-1', ada, { contributors: [raj] }), item('A-2', ada, { contributors: [raj], priority: 'Highest' }), item('A-3', ada)], NOW)[0].top;
  assert.deepEqual(t.map((x) => x.key), ['A-3', 'A-2', 'A-1']);
});

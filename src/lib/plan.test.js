import test from 'node:test';
import assert from 'node:assert/strict';
import { riskOf, rank, suggest, progress, checklistTask, mergeRemap } from './plan.js';

const SAM = 'sam';
const NOW = new Date('2026-12-01T00:00:00Z');
const ana = { accountId: 'ana', name: 'Ana', count: 1 };
const raj = { accountId: 'raj', name: 'Raj', count: 1 };

test('only-you item is high risk; the leaver is not counted as a contributor', () => {
  const r = riskOf({ kind: 'page', contributors: [{ accountId: SAM, name: 'Sam' }] }, SAM, NOW);
  assert.equal(r.onlyYou, true);
  assert.equal(r.level, 'high');
  assert.match(r.reasons[0], /No one else/);
});

test('shared low-stakes item is low risk', () => {
  const r = riskOf({ kind: 'page', contributors: [ana] }, SAM, NOW);
  assert.equal(r.onlyYou, false);
  assert.equal(r.level, 'low');
});

test('due date, priority and customer-facing raise the score', () => {
  const base = riskOf({ kind: 'jira', contributors: [ana] }, SAM, NOW).score;
  const soon = riskOf({ kind: 'jira', contributors: [ana], dueDate: '2026-12-10' }, SAM, NOW);
  const late = riskOf({ kind: 'jira', contributors: [ana], dueDate: '2026-11-01' }, SAM, NOW);
  const hot = riskOf({ kind: 'jira', contributors: [ana], priority: 'High', customerFacing: true }, SAM, NOW);
  assert.equal(soon.score, base + 20);
  assert.match(soon.reasons[0], /Due in 9 days/);
  assert.equal(late.score, base + 25);
  assert.equal(hot.score, base + 30);
  assert.equal(hot.level, 'medium');
});

test('items with unknown contributors are never "only you"', () => {
  assert.equal(riskOf({ kind: 'goal', contributors: [], contributorsKnown: false }, SAM, NOW).onlyYou, false);
  assert.equal(riskOf({ kind: 'page', contributors: [], contributorsKnown: false }, SAM, NOW).level, 'low');
  assert.deepEqual(riskOf({ kind: 'goal', contributors: [], contributorsKnown: false }, SAM, NOW).reasons, ['Other contributors not checked']);
  assert.equal(riskOf({ kind: 'page', contributors: [], contributorsKnown: true }, SAM, NOW).onlyYou, true);
});

test('teams are never "only you" (membership is not ownership)', () => {
  assert.equal(riskOf({ kind: 'team', contributors: [] }, SAM, NOW).onlyYou, false);
});

test('rank puts only-you items first, then by score, then by title', () => {
  const ranked = rank(
    [
      { id: '1', kind: 'goal', title: 'B goal', contributors: [ana] },
      { id: '2', kind: 'page', title: 'Runbook', contributors: [] },
      { id: '3', kind: 'jira', title: 'A bug', contributors: [ana], priority: 'Highest' },
      { id: '4', kind: 'jira', title: 'A2', contributors: [] },
    ],
    SAM,
    NOW,
  );
  assert.deepEqual(ranked.map((i) => i.id), ['4', '2', '3', '1']);
});

test('suggest prefers whoever worked on the item', () => {
  const [item] = suggest(rank([{ id: '1', kind: 'jira', title: 'x', contributors: [raj, { ...ana, count: 3 }] }], SAM, NOW), SAM);
  assert.equal(item.suggestion.accountId, 'ana');
  assert.match(item.suggestion.why, /3 times/);
  assert.equal(item.alternatives[0].accountId, 'raj');
});

test('suggest falls back to people who touch the leaver\'s other work, then teammates', () => {
  const items = rank(
    [
      { id: '1', kind: 'page', title: 'only Sam', contributors: [] },
      { id: '2', kind: 'jira', title: 'shared', contributors: [raj] },
    ],
    SAM,
    NOW,
  );
  const out = suggest(items, SAM, [{ accountId: 'tia', name: 'Tia' }]);
  const onlySam = out.find((i) => i.id === '1');
  assert.equal(onlySam.suggestion.accountId, 'raj');
  assert.match(onlySam.suggestion.why, /other items/);
  assert.equal(onlySam.alternatives[0].why, 'Same team');
});

test('suggest never proposes the leaver and spreads load on ties', () => {
  const items = rank(
    [
      { id: '1', kind: 'page', title: 'p1', contributors: [] },
      { id: '2', kind: 'page', title: 'p2', contributors: [] },
    ],
    SAM,
    NOW,
  );
  const out = suggest(items, SAM, [{ accountId: SAM, name: 'Sam' }, { accountId: 'tia', name: 'Tia' }, { accountId: 'uma', name: 'Uma' }]);
  assert.ok(out.every((i) => i.suggestion.accountId !== SAM));
  assert.notEqual(out[0].suggestion.accountId, out[1].suggestion.accountId);
});

test('suggest returns null when nobody is known, and none for teams', () => {
  const out = suggest(rank([{ id: '1', kind: 'jira', title: 'x', contributors: [] }, { id: 't', kind: 'team', title: 'T', contributors: [ana] }], SAM, NOW), SAM);
  assert.equal(out.find((i) => i.id === '1').suggestion.accountId, 'ana');
  assert.equal(out.find((i) => i.id === 't').suggestion, null);
  assert.equal(suggest(rank([{ id: '1', kind: 'jira', title: 'x' }], SAM, NOW), SAM)[0].suggestion, null);
});

test('progress and checklist tasks', () => {
  assert.deepEqual(progress([]), { done: 0, total: 0, complete: false });
  assert.deepEqual(progress([{ status: 'done' }, { status: 'open' }]), { done: 1, total: 2, complete: false });
  assert.equal(progress([{ status: 'done' }]).complete, true);
  // Jira and pages move by API; every other kind is a checklist task with what to do.
  assert.equal(checklistTask({ kind: 'jira' }), null);
  assert.equal(checklistTask({ kind: 'page' }), null);
  for (const kind of ['goal', 'project', 'team', 'something-new']) assert.match(checklistTask({ kind }), /mark done/, kind);
});

test('mergeRemap keeps decisions and results, keeps handled items that vanished, drops untouched ones', () => {
  const old = [
    { id: 'a', title: 'old a', status: 'done', note: 'Assigned to Ana', how: 'api', by: 'mo', at: 't1' },
    { id: 'b', title: 'old b', status: 'open', decision: { accountId: 'raj', name: 'Raj' } },
    { id: 'gone-done', title: 'x', status: 'done', note: 'n' },
    { id: 'gone-decided', title: 'y', status: 'open', decision: { accountId: 'ana', name: 'Ana' } },
    { id: 'gone-untouched', title: 'z', status: 'open' },
  ];
  const fresh = [{ id: 'b', title: 'new b' }, { id: 'a', title: 'new a' }, { id: 'c', title: 'new c' }];
  const out = mergeRemap(old, fresh);
  assert.deepEqual(out.map((i) => i.id), ['b', 'a', 'c', 'gone-done', 'gone-decided']);
  assert.equal(out[0].title, 'new b');
  assert.deepEqual(out[0].decision, { accountId: 'raj', name: 'Raj' });
  assert.deepEqual([out[1].status, out[1].note, out[1].by], ['done', 'Assigned to Ana', 'mo']);
  assert.equal(out[2].status, 'open');
  assert.equal(out[3].stale, true);
  assert.equal(out[4].stale, true);
  assert.deepEqual(mergeRemap(undefined, [{ id: 'n' }]), [{ id: 'n', status: 'open' }]);
});

test('"works on N of the leaver\'s other items" counts items, not edits', () => {
  const items = rank(
    [
      { id: '1', kind: 'page', title: 'only', contributors: [] },
      { id: '2', kind: 'page', title: 'busy', contributors: [{ accountId: 'raj', name: 'Raj', count: 25 }] },
    ],
    SAM,
    NOW,
  );
  const out = suggest(items, SAM);
  assert.equal(out.find((i) => i.id === '1').suggestion.why, "Works on 1 of the leaver's other items");
});

test('suggest avoids the plan manager when someone else fits (Fable J2)', () => {
  const item = (id, contributors) => ({ id, kind: 'jira', title: id, contributors, risk: { level: 'low', onlyYou: false, reasons: [] } });
  const boss = { accountId: 'boss', name: 'Boss' };
  const raj = { accountId: 'raj', name: 'Raj' };
  const r = suggest([item('A', [boss, boss, boss]), item('B', [raj])], 'ada', [], { avoid: 'boss' });
  assert.equal(r[0].suggestion.accountId, 'raj'); // the manager touched A most, Raj is still suggested
  assert.equal(r[0].alternatives[0].accountId, 'boss');
  // Nobody else: the manager is still suggested rather than nobody.
  assert.equal(suggest([item('A', [boss])], 'ada', [], { avoid: 'boss' })[0].suggestion.accountId, 'boss');
  // No avoid: unchanged.
  assert.equal(suggest([item('A', [boss, boss, boss]), item('B', [raj])], 'ada')[0].suggestion.accountId, 'boss');
});

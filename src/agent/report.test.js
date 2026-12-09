import test from 'node:test';
import assert from 'node:assert/strict';
import { runCounts, runReport } from './report.js';

const tool = (effect, ok, extra = {}) => ({ kind: 'tool', tool: 'x', effect, ok, denied: false, readBack: ok ? 'assignee is ana' : undefined, ...extra });
const TRACE = [
  tool('read', true),
  tool('write', true),
  tool('write', true),
  tool('write', false, { error: 'Jira 500' }),
  tool('write', false, { denied: true }),
  tool('write', true, { readBack: 'owner unchanged' }), // Confluence ignored it
  tool('write', false, { error: 'refused before approval: Tia has 27 open work items' }), // nothing tried
  tool('irreversible', true, { readBack: 'comment 1' }), // not a plan item
  { kind: 'model' },
];

test('counts confirmed plan writes; refused-before-approval calls, reads and irreversible actions do not count', () => {
  assert.deepEqual(runCounts(TRACE), { changed: 2, failed: 2, rejected: 1 });
});

test('the report names no one and says what is left for the manager', () => {
  assert.equal(runReport('done', TRACE), 'The handover agent finished: 2 changes were made and confirmed; 2 changes did not go through and are left for the manager to do by hand; 1 proposal was rejected by the manager. The plan shows each item.');
  assert.equal(runReport('cancelled', [tool('write', true)]), 'The handover agent stopped before it finished: 1 change was made and confirmed. The plan shows each item.');
  assert.match(runReport('failed', [tool('write', false, { error: 'x' })]), /^The handover agent stopped before it finished: no change was made; 1 change did not go through/);
  assert.equal(runReport('done', [tool('read', true), tool('write', false, { error: 'refused before approval: x' })]), null); // finished, nothing tried
  assert.equal(runReport('failed', []), 'The handover agent stopped before it finished: no change was made. The plan shows each item.');
});

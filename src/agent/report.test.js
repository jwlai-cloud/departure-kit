import test from 'node:test';
import assert from 'node:assert/strict';
import { runCounts, runReport } from './report.js';

const tool = (effect, ok, denied = false) => ({ kind: 'tool', tool: 'x', effect, ok, denied });
const TRACE = [tool('read', true), tool('write', true), tool('write', true), tool('write', false), tool('write', false, true), { kind: 'model' }];

test('counts writes that changed, failed and were rejected; reads do not count', () => {
  assert.deepEqual(runCounts(TRACE), { changed: 2, failed: 1, rejected: 1 });
});

test('the report names no one and says what is left for the manager', () => {
  assert.equal(runReport('done', TRACE), 'The handover agent finished: 2 changes were made and read back; 1 change failed and is left for the manager to do by hand; 1 proposal was rejected by the manager. The plan shows each item.');
  assert.equal(runReport('stopped', [tool('write', true)]), 'The handover agent stopped (stopped): 1 change was made and read back. The plan shows each item.');
  assert.equal(runReport('done', [tool('read', true)]), null); // nothing to report
  assert.match(runReport('failed', []), /^The handover agent stopped \(failed\): 0 changes were made/);
});

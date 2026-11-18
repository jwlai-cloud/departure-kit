import test from 'node:test';
import assert from 'node:assert/strict';
import { IDLE_DAYS, daysIdle, isIdle, mustNotBeIdle } from './idle.js';

const NOW = Date.parse('2026-11-18T00:00:00Z');
const ago = (d) => new Date(NOW - d * 86_400_000).toISOString();

test('idle: more than 90 days without an update and nobody but the leaver; unknown dates are not idle', () => {
  assert.equal(IDLE_DAYS, 90);
  assert.equal(daysIdle(ago(91), NOW), 91);
  assert.equal(isIdle({ updated: ago(90), others: 0 }, NOW), false);
  assert.equal(isIdle({ updated: ago(91), others: 0 }, NOW), true);
  assert.equal(isIdle({ updated: ago(400), others: 1 }, NOW), false); // someone else worked on it: hand it over
  assert.equal(isIdle({ updated: undefined, others: 0 }, NOW), false);
  assert.throws(() => mustNotBeIdle('DKD-6', { updated: ago(261), others: 0 }, NOW), /DKD-6 has had no update for 261 days.*close_candidate.*close: true/);
  assert.doesNotThrow(() => mustNotBeIdle('DKD-6', { updated: ago(10), others: 0 }, NOW));
  assert.equal(isIdle({ updated: ago(400), others: null }, NOW), false); // contributors unknown
  // Jira's own format (+0000), as the tools receive it
  assert.equal(daysIdle('2026-08-19T23:00:00.000+0000', NOW), 90);
  assert.equal(daysIdle('2026-08-19T00:00:00.000+0200', NOW), 91);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { runEvals, runScenario } from '../../vendor/agent/evals.js';
import { handoverAgent } from './handover.js';
import { scenarios } from './evals/scenarios.js';

test('golden scenarios pass in replay (hand-written recordings)', async () => {
  const res = await runEvals(handoverAgent, scenarios);
  const failed = (res.results ?? []).filter((r) => !r.pass).map((r) => `${r.name}: ${r.failures.join('; ')}`);
  assert.deepEqual(failed, []);
  assert.equal(res.rate, 1);
  assert.ok(scenarios.length >= 10);
});

test('the uncited claim is dropped, the cited one kept', async () => {
  const s = scenarios.find((x) => x.name.startsWith('an uncited claim'));
  const { run } = await runScenario(handoverAgent, s);
  assert.equal(run.answer.claims.length, 1);
  assert.equal(run.answer.dropped.length, 1);
  assert.match(run.answer.dropped[0].text ?? String(run.answer.dropped[0]), /last year/);
});

test('every write the agent makes waits for a person', async () => {
  for (const t of handoverAgent.tools.filter((x) => x.effect !== 'read')) {
    assert.equal(handoverAgent.policy({ tool: t, args: {}, run: {} }), false, t.name);
  }
});

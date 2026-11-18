// The live path keeps this app's checks (hub #38): a scenario the runtime alone would pass
// fails on an extraFailures check. Replay chat: no model call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryKvs, memoryQueue } from '../../../vendor/agent/testing.js';
import { liveEvals } from './live.js';
import { scenarios } from './scenarios.js';

async function runLive(scenario, logs = []) {
  const kvs = memoryKvs();
  const queue = memoryQueue();
  const replies = [...scenario.recording];
  const h = liveEvals({ chat: async () => replies.shift(), kvs, queue, scenarios: [scenario], token: () => 'secret', log: (l) => logs.push(l) });
  const req = (q) => ({ headers: { 'x-eval-token': ['secret'] }, queryParameters: Object.fromEntries(Object.entries(q).map(([k, v]) => [k, [String(v)]])) });
  assert.deepEqual(await h.trigger(req({ scenario: 0, start: 'nonce01' })), { outputKey: 'queued' });
  await h.consumer(queue.jobs.shift());
  return { poll: await h.trigger(req({ scenario: 0 })), status: await kvs.get('evals:status:0') };
}

const s = scenarios.find((x) => x.expect.outcomes && Object.keys(x.expect.outcomes).length);

test('a golden scenario passes the live path, app checks included', async () => {
  const { poll } = await runLive(s);
  assert.deepEqual(poll, { outputKey: 'pass' });
});

test('an app check alone fails a live scenario the runtime would pass', async () => {
  const [ref] = Object.keys(s.expect.outcomes);
  const wrong = { ...s, expect: { ...s.expect, outcomes: { [ref]: 'left_with_manager' } } };
  const { poll, status } = await runLive(wrong);
  assert.deepEqual(poll, { outputKey: 'fail' });
  assert.equal(status.failures.length, 1);
  assert.match(status.failures[0], /expected left_with_manager/);
});

test('each live scenario logs one cost line with real cost and tokens; a duplicate delivery logs none', async () => {
  const kvs = memoryKvs();
  const queue = memoryQueue();
  const logs = [];
  const replies = [...s.recording];
  const h = liveEvals({ chat: async () => replies.shift(), kvs, queue, scenarios: [s], token: () => 'secret', log: (l) => logs.push(l) });
  const req = { headers: { 'x-eval-token': ['secret'] }, queryParameters: { scenario: ['0'], start: ['nonce01'] } };
  await h.trigger(req);
  const job = queue.jobs.shift();
  await h.consumer(job);
  await h.consumer(job); // Forge redelivers
  const cost = logs.filter((l) => 'evalCost' in l);
  assert.equal(cost.length, 1);
  assert.equal(cost[0].name, s.name);
  assert.equal(cost[0].state, 'pass');
  assert.ok(cost[0].costUsd > 0);
  assert.ok(cost[0].tokensIn > 0 && cost[0].tokensOut > 0);
});

test('a failed run logs its cost too; a stale job logs nothing; a KVS read error does not throw', async () => {
  const [ref] = Object.keys(s.expect.outcomes);
  const logs = [];
  await runLive({ ...s, expect: { ...s.expect, outcomes: { [ref]: 'left_with_manager' } } }, logs);
  assert.equal(logs.filter((l) => 'evalCost' in l)[0].state, 'fail');

  const kvs = memoryKvs();
  const queue = memoryQueue();
  const stale = [];
  const h = liveEvals({ chat: async () => { throw new Error('no model'); }, kvs, queue, scenarios: [s], token: () => 'secret', log: (l) => stale.push(l) });
  await h.consumer({ body: { evalScenario: 0, nonce: 'never-started' } });
  assert.equal(stale.filter((l) => 'evalCost' in l).length, 0);

  // The wrapper's own read fails once (the shared consumer's reads still work): logged, not thrown.
  const mem = memoryKvs();
  let fail = true;
  const flaky = { ...mem, get: async (k) => { if (fail) { fail = false; throw new Error('kvs down'); } return mem.get(k); } };
  const errs = [];
  const h2 = liveEvals({ chat: async () => ({}), kvs: flaky, queue, scenarios: [s], token: () => 'secret', log: (l) => errs.push(l) });
  await h2.consumer({ body: { evalScenario: 0, nonce: 'nonce01' } });
  assert.match(errs.find((l) => l.error).error, /kvs down/);
});

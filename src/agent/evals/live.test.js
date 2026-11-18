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

test('each live scenario logs one cost line: name, state, cost and tokens', async () => {
  const logs = [];
  await runLive(s, logs);
  const cost = logs.filter((l) => 'evalCost' in l);
  assert.equal(cost.length, 1);
  assert.deepEqual(Object.keys(cost[0]), ['evalCost', 'name', 'state', 'costUsd', 'tokensIn', 'tokensOut']);
  assert.equal(cost[0].name, s.name);
  assert.equal(cost[0].state, 'pass');
  assert.equal(typeof cost[0].costUsd, 'number');
});

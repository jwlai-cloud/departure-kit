import test from 'node:test';
import assert from 'node:assert/strict';
import { retry } from './retry.js';

const quiet = { sleep: async () => {}, label: 'test' };

test('a push that fails twice then works is delivered once', async () => {
  let tries = 0;
  const out = await retry(async () => (++tries < 3 ? Promise.reject(new Error('400 Bad Request')) : 'ok'), quiet);
  assert.equal(out, 'ok');
  assert.equal(tries, 3);
});

test('after the last wait the error comes back', async () => {
  let tries = 0;
  const slept = [];
  await assert.rejects(retry(async () => { tries++; throw new Error('400 Bad Request'); }, { ...quiet, sleep: async (ms) => slept.push(ms) }), /400/);
  assert.equal(tries, 4);
  assert.deepEqual(slept, [2000, 5000, 15000]);
});

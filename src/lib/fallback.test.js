// #8: the daily cap and a model timeout both end in the code-built fallback, with no
// thrown error, and the page still renders. Replay only: the fake chat never calls a model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLlm } from '../../vendor/llm/index.js';
import { dailyCap, whyNoModel, agentFallbackNote, reasonCode } from './fallback.js';
import { runScenario } from '../../vendor/agent/evals.js';
import { handoverAgent } from '../agent/handover.js';
import { scenarios } from '../agent/evals/scenarios.js';
import { validateHandover, fallbackHandover, handoverStorage, HANDOVER_SYSTEM, handoverUser } from './handover.js';

const plan = {
  leaver: { name: 'Ada' },
  items: [
    { id: 'jira:1', kind: 'jira', key: 'DKD-1', title: 'Renew the TLS certificate', risk: { level: 'high', onlyYou: true, reasons: [] }, status: 'open' },
    { id: 'page:2', kind: 'page', pageId: '2', title: 'Runbook', risk: { level: 'low', onlyYou: false, reasons: [] }, status: 'open' },
  ],
};

function memStore() {
  const m = new Map();
  return {
    get: async (k) => m.get(k),
    set: async (k, v, o) => {
      if (o?.keyPolicy === 'FAIL_IF_EXISTS' && m.has(k)) throw Object.assign(new Error('exists'), { code: 'KEY_CONFLICT' });
      m.set(k, v);
    },
  };
}

const call = (llm) =>
  llm({ system: HANDOVER_SYSTEM, user: handoverUser(plan), validate: (v) => validateHandover(v, plan), fallback: () => fallbackHandover(plan), timeoutMs: 20 });

test('daily cap reached: no model call, the code-built handover, a plain reason', async () => {
  let calls = 0;
  const llm = createLlm({ chat: async () => { calls++; return {}; }, store: memStore(), dailyCap: 0 });
  const r = await call(llm);
  assert.equal(calls, 0);
  assert.equal(r.source, 'fallback');
  assert.deepEqual(r.value, fallbackHandover(plan));
  assert.equal(reasonCode(r.reason), 'cap');
  assert.match(whyNoModel(reasonCode(r.reason)), /AI limit/);
  assert.match(handoverStorage(plan, r.value), /Renew the TLS certificate/);
});

test('model timeout: the code-built handover, a plain reason', async () => {
  const llm = createLlm({ chat: () => new Promise(() => {}), store: memStore(), dailyCap: 5 });
  const r = await call(llm);
  assert.equal(r.source, 'fallback');
  assert.deepEqual(r.value, fallbackHandover(plan));
  assert.equal(reasonCode(r.reason), 'timeout');
  assert.equal(whyNoModel('timeout'), 'the model took too long');
});

test('the fallback handover passes the same check a model answer must pass', () => {
  assert.deepEqual(validateHandover(fallbackHandover(plan), plan), fallbackHandover(plan));
});

test('the real agent at cap 0 stops before any model call, and the note says why', async () => {
  const { run, recording } = await runScenario({ ...handoverAgent, dailyCap: 0 }, { ...scenarios[0], recording: [] });
  assert.equal(recording.length, 0);
  assert.equal(run.status, 'stopped');
  assert.equal(reasonCode(run.reason), 'cap');
  assert.match(agentFallbackNote({ status: run.status, stopCode: reasonCode(run.reason) }), /^Today's AI limit.*suggested owner/);
});

test('other endings point to the code-built plan too; a finished run gets no note', () => {
  assert.match(agentFallbackNote({ status: 'failed', stopCode: 'other' }), /^The agent run failed/);
  assert.match(agentFallbackNote({ status: 'stopped', stopCode: 'other' }), /^The agent stopped/);
  assert.equal(agentFallbackNote({ status: 'done' }), null);
  assert.equal(agentFallbackNote(null), null);
  assert.equal(reasonCode('upstream said: daily cap reached somewhere'), 'other');
  assert.match(whyNoModel('other'), /could not be used/);
});

test('DK_DAILY_CAP only lowers the cap; anything else keeps 50', () => {
  assert.equal(dailyCap({ DK_DAILY_CAP: '0' }), 0);
  assert.equal(dailyCap({ DK_DAILY_CAP: '7' }), 7);
  assert.equal(dailyCap({ DK_DAILY_CAP: '1000000' }), 50);
  for (const v of [undefined, '', ' ', 'x', '-1', '1.5', '1e3']) assert.equal(dailyCap({ DK_DAILY_CAP: v }), 50, String(v));
});

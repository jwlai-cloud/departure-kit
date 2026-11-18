// #8: the daily cap and a model timeout both end in the code-built fallback, with no
// thrown error, and the page still renders. Replay only: the fake chat never calls a model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLlm } from '../../vendor/llm/index.js';
import { dailyCap, whyNoModel, agentFallbackNote } from './fallback.js';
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
  assert.match(whyNoModel(r.reason), /AI limit/);
  assert.match(handoverStorage(plan, r.value), /Renew the TLS certificate/);
});

test('model timeout: the code-built handover, a plain reason', async () => {
  const llm = createLlm({ chat: () => new Promise(() => {}), store: memStore(), dailyCap: 5 });
  const r = await call(llm);
  assert.equal(r.source, 'fallback');
  assert.deepEqual(r.value, fallbackHandover(plan));
  assert.equal(whyNoModel(r.reason), 'the model took too long');
});

test('the fallback handover passes the same check a model answer must pass', () => {
  assert.deepEqual(validateHandover(fallbackHandover(plan), plan), fallbackHandover(plan));
});

test('the agent run ending on the cap, a failure or a stop points to the code-built plan', () => {
  assert.match(agentFallbackNote({ status: 'stopped', reason: 'daily cap of 50 model calls reached' }), /^Today's AI limit.*suggested owner/);
  assert.match(agentFallbackNote({ status: 'failed', reason: 'model call timed out' }), /^The agent run failed/);
  assert.match(agentFallbackNote({ status: 'stopped', reason: 'step budget of 14 model calls used' }), /^The agent stopped/);
  assert.equal(agentFallbackNote({ status: 'done' }), null);
  assert.equal(agentFallbackNote(null), null);
});

test('DK_DAILY_CAP lowers the cap; anything else keeps 50', () => {
  assert.equal(dailyCap({ DK_DAILY_CAP: '0' }), 0);
  assert.equal(dailyCap({ DK_DAILY_CAP: '7' }), 7);
  for (const v of [undefined, '', 'x', '-1', '1.5']) assert.equal(dailyCap({ DK_DAILY_CAP: v }), 50, String(v));
});

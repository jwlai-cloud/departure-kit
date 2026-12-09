import test from 'node:test';
import assert from 'node:assert/strict';
import { describeCall, readableView } from './describe.js';

const plan = {
  leaver: { accountId: 'ada', name: 'Ada Isadora' },
  items: [
    { id: 'jira:1', kind: 'jira', key: 'DKD-3', title: 'DKD-3 Vendor contract renewal', suggestion: { accountId: 'alana', name: 'Alana Grant' } },
    { id: 'page:9', kind: 'page', pageId: '9', title: 'Billing runbook' },
  ],
  teammates: [{ accountId: 'raj', name: 'Raj Patel' }],
};

test('approval text names the item and the person, not IDs', () => {
  assert.equal(describeCall('reassign_work_item', { key: 'DKD-3', accountId: 'alana' }, plan), 'Reassign DKD-3 Vendor contract renewal to Alana Grant');
  assert.equal(describeCall('change_page_owner', { pageId: '9', accountId: 'raj' }, plan), 'Make Raj Patel the owner of Billing runbook');
  assert.equal(describeCall('reassign_work_item', { key: 'DKD-3', accountId: 'zz' }, plan), 'Reassign DKD-3 Vendor contract renewal to someone not in this plan');
  assert.match(describeCall('comment_on_request', { body: 'Handover started.' }, plan), /emails the requester\): "Handover started\."/);
  assert.equal(describeCall('propose_checklist_task', { ref: 'DKD-3', reason: 'Idle since March', close: true }, plan), 'Close rather than hand over: DKD-3 Vendor contract renewal. Reason: Idle since March');
  assert.equal(describeCall('unknown_tool', {}, plan), null);
  assert.equal(describeCall('reassign_work_item', {}, plan), 'Reassign an item to someone not named'); // no IDs: no crash
});

test('the view keeps the runtime shape and replaces only parseable tool rows and pending args', () => {
  const view = {
    status: 'awaiting_approval',
    rows: [
      { kind: 'proposed', label: 'Proposed reassign_work_item', text: '{"key":"DKD-3","accountId":"alana"}' },
      { kind: 'changed', label: 'Read back', text: 'assignee is alana' },
      { kind: 'looked', label: 'Looked at get_page', text: 'not json' },
    ],
    pending: [{ callId: 'c4', tool: 'reassign_work_item', effect: 'write', args: { key: 'DKD-3', accountId: 'alana' } }],
  };
  const v = readableView(view, plan);
  assert.equal(v.rows[0].text, 'Reassign DKD-3 Vendor contract renewal to Alana Grant');
  assert.equal(v.rows[1].text, 'assignee is Alana Grant');
  assert.equal(v.rows[2].text, 'not json');
  assert.equal(v.pending[0].args, 'Reassign DKD-3 Vendor contract renewal to Alana Grant');
  assert.equal(v.status, 'awaiting_approval');
});

test('review fixes: the full handover page content, the whole reason, twin names told apart, no "undefined"', () => {
  const page = describeCall('write_handover_page', { summary: 'Ada owns 3 risky items.', questions: [{ itemId: 'jira:1', question: 'Where is the contract?' }] }, plan);
  assert.equal(page, 'Write the handover page. Summary: "Ada owns 3 risky items." Questions for Ada Isadora: 1) DKD-3 Vendor contract renewal: Where is the contract?');
  assert.equal(describeCall('propose_checklist_task', { ref: 'DKD-3', reason: 'x'.repeat(300) }, plan).endsWith('x'.repeat(300)), true);
  const twins = { ...plan, teammates: [{ accountId: 'alana', name: 'Alana Grant' }, { accountId: 'other-alana-0042', name: 'Alana Grant' }] };
  assert.equal(describeCall('reassign_work_item', { key: 'DKD-3', accountId: 'other-alana-0042' }, twins), 'Reassign DKD-3 Vendor contract renewal to Alana Grant (account …a-0042)');
  assert.equal(describeCall('walk_person_graph', { accountId: 'ada' }, { leaver: { accountId: 'ada' } }), 'Everything someone not in this plan owns');
});

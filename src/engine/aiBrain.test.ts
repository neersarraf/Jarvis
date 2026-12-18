import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_BRAIN_JSON_SCHEMA, normalizeAiBrainPlan } from './aiBrain';

test('normalizeAiBrainPlan parses multi-action indirect Hinglish commands cleanly', () => {
  const plan = normalizeAiBrainPlan({
    mode: 'multi_action',
    spokenReply: '**Yes Boss**, torch on kar di hai aur *subah 5:30* ka gym alarm set kar diya.',
    statusBadge: 'AI · Torch + Alarm',
    needsLiveSearch: false,
    searchQuery: '',
    needsFollowUpMic: false,
    quickReplies: ['Brightness kam karo', 'Phone silent karo', 'Battery status', 'Extra ignored'],
    actions: [
      { type: 'torch', enabled: true },
      { type: 'set_alarm', hour24: 5, minute: 30, label: 'Gym' },
      { type: 'invalid_action_should_be_dropped', target: 'nobody' },
    ],
  });

  assert.equal(plan.mode, 'multi_action');
  assert.equal(
    plan.spokenReply,
    'Yes Boss, torch on kar di hai aur subah 5:30 ka gym alarm set kar diya.'
  );
  assert.equal(plan.actions.length, 2);
  assert.deepEqual(plan.actions[0], { type: 'torch', enabled: true });
  assert.deepEqual(plan.actions[1], {
    type: 'set_alarm',
    hour24: 5,
    minute: 30,
    label: 'Gym',
  });
  assert.equal(plan.quickReplies.length, 3);
});

test('normalizeAiBrainPlan clamps numeric parameters and handles malformed input safely', () => {
  const plan = normalizeAiBrainPlan({
    mode: 'unknown_mode',
    spokenReply: '   ',
    needsLiveSearch: true,
    searchQuery: 'Delhi weather today',
    needsFollowUpMic: true,
    actions: [
      { type: 'brightness', percent: 250 },
      { type: 'set_alarm', hour24: 29, minute: -5 },
      { type: 'set_timer', seconds: 0 },
    ],
    sources: [
      { title: 'IMD Weather', url: 'https://mausam.imd.gov.in/' },
      { title: 'Bad URL', url: 'javascript:alert(1)' },
    ],
  });

  assert.equal(plan.mode, 'multi_action');
  assert.ok(plan.spokenReply.length > 0);
  assert.equal(plan.actions[0].percent, 100);
  assert.equal(plan.actions[1].hour24, 23);
  assert.equal(plan.actions[1].minute, 0);
  assert.equal(plan.actions[2].seconds, 1);
  assert.equal(plan.sources.length, 1);
  assert.equal(plan.sources[0].title, 'IMD Weather');
  assert.equal(plan.needsFollowUpMic, true);
});

test('AI_BRAIN_JSON_SCHEMA uses lowercase JSON Schema types required by Interactions API', () => {
  assert.equal(AI_BRAIN_JSON_SCHEMA.type, 'object');
  assert.equal(AI_BRAIN_JSON_SCHEMA.properties.actions.type, 'array');
  assert.equal(AI_BRAIN_JSON_SCHEMA.properties.needsLiveSearch.type, 'boolean');
});

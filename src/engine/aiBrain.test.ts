import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_BRAIN_JSON_SCHEMA,
  chooseAdaptiveThinkingLevel,
  normalizeAiBrainPlan,
} from './aiBrain';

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

test('normalizeAiBrainPlan preserves up to 5 chained actions, emotion, voiceStyleHint, and autoMemories', () => {
  const plan = normalizeAiBrainPlan({
    mode: 'multi_action',
    spokenReply: 'Bilkul Boss, sab set kar diya!',
    detectedEmotion: 'stressed',
    voiceStyleHint: 'Speak warmly, calmly, and reassuringly in Indian Hinglish.',
    heardTranscript: 'Mera mood off hai, calm music chalao aur brightness kam karo',
    autoMemories: [
      { key: 'favorite_drink', fact: 'User loves adrak wali chai in evenings', category: 'preference' },
      { key: 'work_shift', fact: 'Office starts at 9:30 AM', category: 'work' },
      { key: 'extra_ignored', fact: 'Should be capped at 2', category: 'other' },
    ],
    actions: [
      { type: 'brightness', percent: 30 },
      { type: 'dnd', enabled: true },
      { type: 'play_music', mood: 'relax' },
      { type: 'set_alarm', hour24: 7, minute: 0, label: 'Wake up' },
      { type: 'torch', enabled: false },
      { type: 'volume', mode: 'down' }, // 6th action should be capped at 5
    ],
  });

  assert.equal(plan.actions.length, 5);
  assert.equal(plan.detectedEmotion, 'stressed');
  assert.ok(plan.voiceStyleHint?.includes('warmly'));
  assert.equal(plan.heardTranscript, 'Mera mood off hai, calm music chalao aur brightness kam karo');
  assert.equal(plan.autoMemories?.length, 2);
  assert.equal(plan.autoMemories?.[0].category, 'preference');
});

test('chooseAdaptiveThinkingLevel picks fast/medium/high/xhigh smartly based on depthMode and query', () => {
  assert.equal(chooseAdaptiveThinkingLevel('torch on', 'fast'), 'low');
  assert.equal(chooseAdaptiveThinkingLevel('kya haal hai', 'deep'), 'high');
  assert.equal(chooseAdaptiveThinkingLevel('hello', 'max'), 'xhigh');
  assert.equal(chooseAdaptiveThinkingLevel('torch on', 'auto'), 'low');
  assert.equal(
    chooseAdaptiveThinkingLevel('Mujhe 30 din ka full business plan aur step by step strategy compare karke samjhao', 'auto'),
    'high'
  );
});

test('AI_BRAIN_JSON_SCHEMA uses lowercase JSON Schema types required by Interactions API', () => {
  assert.equal(AI_BRAIN_JSON_SCHEMA.type, 'object');
  assert.equal(AI_BRAIN_JSON_SCHEMA.properties.actions.type, 'array');
  assert.equal(AI_BRAIN_JSON_SCHEMA.properties.needsLiveSearch.type, 'boolean');
  assert.equal(AI_BRAIN_JSON_SCHEMA.properties.autoMemories.type, 'array');
});

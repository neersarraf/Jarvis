import assert from 'node:assert/strict';
import test from 'node:test';
import {
  customRuleToVoiceCommand,
  matchCustomVoiceRule,
  parseImportedCustomRules,
  parseTriggerListInput,
  SEED_CUSTOM_RULES,
  serializeCustomRules,
  validateCustomRuleDraft,
  type CustomVoiceRule,
} from './customRules';

test('parseTriggerListInput splits comma and newline phrases and deduplicates case-insensitively', () => {
  const parsed = parseTriggerListInput('Subah ho gayi, Start my day\nsubha, subah ho gayi');
  assert.deepEqual(parsed, ['Subah ho gayi', 'Start my day', 'subha']);
});

test('matchCustomVoiceRule matches Hinglish and English triggers while stripping Jarvis wake prefix', () => {
  const matchHi = matchCustomVoiceRule('Jarvis, subah ho gayi!', SEED_CUSTOM_RULES);
  assert.ok(matchHi);
  assert.equal(matchHi.rule.id, 'rule-seed-morning');
  assert.equal(matchHi.matchedTrigger, 'Subah ho gayi');

  const matchEn = matchCustomVoiceRule('Hey Jarvis, I reached home just now', SEED_CUSTOM_RULES);
  assert.ok(matchEn);
  assert.equal(matchEn.rule.id, 'rule-seed-home');
});

test('matchCustomVoiceRule ignores disabled rules and prefers exact match over contains match', () => {
  const rules: CustomVoiceRule[] = [
    {
      id: 'r-disabled',
      name: 'Disabled Rule',
      triggers: ['office mode'],
      matchMode: 'contains',
      action: { kind: 'speak_reply', spokenReply: 'Disabled' },
      enabled: false,
      createdAt: '2026-12-14',
    },
    {
      id: 'r-contains',
      name: 'Contains Rule',
      triggers: ['office'],
      matchMode: 'contains',
      action: { kind: 'speak_reply', spokenReply: 'Contains hit' },
      enabled: true,
      createdAt: '2026-12-14',
    },
    {
      id: 'r-exact',
      name: 'Exact Rule',
      triggers: ['office mode'],
      matchMode: 'exact',
      action: { kind: 'speak_reply', spokenReply: 'Exact hit' },
      enabled: true,
      createdAt: '2026-12-14',
    },
  ];

  const matched = matchCustomVoiceRule('Jarvis, office mode', rules);
  assert.ok(matched);
  assert.equal(matched.rule.id, 'r-exact');

  const exactMiss = matchCustomVoiceRule('Jarvis, office mode extra words', rules);
  assert.ok(exactMiss);
  assert.equal(exactMiss.rule.id, 'r-contains');
});

test('customRuleToVoiceCommand maps custom actions to structured VoiceCommands', () => {
  const morningCmd = customRuleToVoiceCommand(SEED_CUSTOM_RULES[0]);
  assert.equal(morningCmd.command.type, 'MorningBriefing');

  const waCmd = customRuleToVoiceCommand(SEED_CUSTOM_RULES[1]);
  assert.equal(waCmd.command.type, 'SendWhatsApp');
  if (waCmd.command.type === 'SendWhatsApp') {
    assert.equal(waCmd.command.recipientQuery, 'Mom');
    assert.equal(waCmd.command.message, 'Ghar pahunch gaya safely!');
  }

  const speakRule: CustomVoiceRule = {
    id: 'r-speak',
    name: 'Focus Mode',
    triggers: ['focus mode'],
    matchMode: 'exact',
    action: { kind: 'speak_reply', spokenReply: 'Focus mode on kar diya hai.' },
    enabled: true,
    createdAt: '2026-12-14',
  };
  const speakCmd = customRuleToVoiceCommand(speakRule);
  assert.equal(speakCmd.command.type, 'ConversationalReply');
  assert.equal(speakCmd.overrideSpokenReply, 'Focus mode on kar diya hai.');
});

test('validateCustomRuleDraft catches missing fields and accepts valid bilingual rule', () => {
  assert.ok(
    validateCustomRuleDraft({
      name: '',
      triggersRaw: 'test',
      action: { kind: 'speak_reply', spokenReply: 'ok' },
    })
  );
  assert.ok(
    validateCustomRuleDraft({
      name: 'Gym Alarm',
      triggersRaw: 'gym time',
      action: { kind: 'set_alarm', time24: 'invalid', label: 'Gym' },
    })
  );
  assert.equal(
    validateCustomRuleDraft({
      name: 'Gym Alarm',
      triggersRaw: 'Gym time, Subah workout',
      action: { kind: 'set_alarm', time24: '06:00', label: 'Gym Workout' },
    }),
    null
  );
});

test('serializeCustomRules and parseImportedCustomRules round-trip valid rules and reject invalid JSON', () => {
  const json = serializeCustomRules(SEED_CUSTOM_RULES);
  const parsed = parseImportedCustomRules(json);
  assert.equal(parsed.error, null);
  assert.equal(parsed.rules.length, SEED_CUSTOM_RULES.length);
  assert.equal(parsed.rules[0].name, SEED_CUSTOM_RULES[0].name);

  const badJson = parseImportedCustomRules('{not valid json');
  assert.ok(badJson.error);
  assert.equal(badJson.rules.length, 0);

  const emptyPayload = parseImportedCustomRules('{"rules": []}');
  assert.ok(emptyPayload.error);
});

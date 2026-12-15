import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTtsCacheKey,
  buildVoiceTestSentence,
  DEFAULT_FEMALE_VOICE_PRESET_ID,
  DEFAULT_MALE_VOICE_PRESET_ID,
  getVoicePresetsForGender,
  resolveRealisticVoicePreset,
  resolveTtsLanguageTag,
  sanitizeTtsText,
} from './realisticVoice';

test('provides realistic Male and Female human voice presets mapped to verified Gemini voices', () => {
  const malePresets = getVoicePresetsForGender('male');
  const femalePresets = getVoicePresetsForGender('female');

  assert.ok(malePresets.length >= 3, 'Expected at least 3 Male voice presets');
  assert.ok(femalePresets.length >= 3, 'Expected at least 3 Female voice presets');

  assert.equal(resolveRealisticVoicePreset('male').id, DEFAULT_MALE_VOICE_PRESET_ID);
  assert.equal(resolveRealisticVoicePreset('female').id, DEFAULT_FEMALE_VOICE_PRESET_ID);

  // Switching gender ignores opposite-gender preset IDs cleanly
  const femaleFallback = resolveRealisticVoicePreset('female', DEFAULT_MALE_VOICE_PRESET_ID);
  assert.equal(femaleFallback.gender, 'female');
  assert.equal(femaleFallback.id, DEFAULT_FEMALE_VOICE_PRESET_ID);

  const malePick = resolveRealisticVoicePreset('male', 'jarvis_puck_friendly');
  assert.equal(malePick.geminiVoice, 'Puck');
});

test('sanitizes URLs and markdown cleanly before neural TTS synthesis', () => {
  const clean = sanitizeTtsText('  **Yes Boss**, YouTube link: https://youtube.com/watch?v=123   ready hai!  ');
  assert.equal(clean, 'Yes Boss, YouTube link: ready hai!');
});

test('normalizes TTS language tags and generates deterministic cache keys', () => {
  assert.equal(resolveTtsLanguageTag('hi-IN'), 'hi-IN');
  assert.equal(resolveTtsLanguageTag('en-US'), 'en-US');
  assert.equal(resolveTtsLanguageTag('unknown-XX'), 'en-IN');

  const k1 = buildTtsCacheKey({
    text: 'Yes Boss! Boliye kya kaam karna hai?',
    presetId: DEFAULT_MALE_VOICE_PRESET_ID,
    locale: 'en-IN',
  });
  const k2 = buildTtsCacheKey({
    text: '  yes boss!   boliye kya kaam karna hai? ',
    presetId: DEFAULT_MALE_VOICE_PRESET_ID,
    locale: 'en-IN',
  });
  assert.equal(k1, k2);
});

test('builds natural Hinglish voice preview sentences for Male and Female personas', () => {
  const maleLine = buildVoiceTestSentence({
    assistantName: 'Jarvis',
    assistantGender: 'male',
    greetingPrefix: 'Yes Boss',
    greetingMode: 'always',
  });
  assert.ok(maleLine.startsWith('Yes Boss, Main Jarvis hoon.'));

  const femaleLine = buildVoiceTestSentence({
    assistantName: 'Friday',
    assistantGender: 'female',
    greetingPrefix: 'Yes Boss',
    greetingMode: 'off',
  });
  assert.ok(femaleLine.startsWith('Main Friday hoon.'));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeHinglishCommand,
  splitCompoundCommands,
  tryConvertVoiceUnits,
  tryEvaluateVoiceMath,
  tryHandleNaturalVoiceTool,
} from './naturalVoiceTools';
import { DEFAULT_HARDWARE_STATE, SEED_NOTES } from './assistantPowerSuite';
import { SEED_CONTACTS } from './seedData';

test('normalizes Devanagari Hindi commands and polite Hinglish fillers', () => {
  assert.equal(normalizeHinglishCommand('ज़रा प्लीज टॉर्च चालू करो').includes('torch on karo'), true);
  assert.equal(normalizeHinglishCommand('Please bhai zara torch on karo'), 'torch on karo');
  assert.equal(normalizeHinglishCommand('दोबारा बोलो'), 'dobara bolo');
});

test('splits chained compound commands safely without breaking WhatsApp or math', () => {
  assert.deepEqual(splitCompoundCommands('Torch on karo aur brightness full karo'), [
    'Torch on karo',
    'brightness full karo',
  ]);
  assert.deepEqual(splitCompoundCommands('WhatsApp Rahul hello aur jaldi aao'), [
    'WhatsApp Rahul hello aur jaldi aao',
  ]);
  assert.deepEqual(splitCompoundCommands('250 plus 480'), ['250 plus 480']);
});

test('evaluates offline Hinglish and English voice math accurately', () => {
  const sum = tryEvaluateVoiceMath('250 plus 480 kitna hota hai');
  assert.equal(sum?.statusLabel, 'Calc: 730');

  const pct = tryEvaluateVoiceMath('1500 ka 18 percent kitna hota hai');
  assert.equal(pct?.statusLabel, 'Calc: 270');

  const root = tryEvaluateVoiceMath('square root of 144');
  assert.equal(root?.statusLabel, 'Calc: 12');
});

test('converts everyday units offline', () => {
  const km = tryConvertVoiceUnits('10 km in miles');
  assert.equal(km?.statusLabel, '10 km = 6.21 miles');

  const temp = tryConvertVoiceUnits('37 celsius to fahrenheit');
  assert.equal(temp?.statusLabel, '37 celsius = 98.6 fahrenheit');
});

test('handles 20+ new natural voice commands (health, selfie, shopping, nearby, SOS, fun)', () => {
  const ctx = {
    assistantName: 'Jarvis',
    lastSpokenReply: 'Battery 78 percent hai.',
    hardware: DEFAULT_HARDWARE_STATE,
    contacts: SEED_CONTACTS,
    notes: SEED_NOTES,
  };

  assert.equal(tryHandleNaturalVoiceTool('Dobara bolo', ctx)?.spokenReply, 'Battery 78 percent hai.');
  assert.equal(tryHandleNaturalVoiceTool('Phone health batao', ctx)?.stage, 'DeviceHardwareController');
  assert.equal(tryHandleNaturalVoiceTool('Selfie lo', ctx)?.statusLabel, 'Selfie Camera Ready');
  assert.equal(tryHandleNaturalVoiceTool('Audio record karo', ctx)?.stage, 'MediaStore.RECORD_SOUND');
  assert.equal(
    tryHandleNaturalVoiceTool('Amazon par power bank dhundo', ctx)?.externalUrl,
    'https://www.amazon.in/s?k=power%20bank'
  );
  assert.equal(
    tryHandleNaturalVoiceTool('Paas me petrol pump dikhao', ctx)?.navigationDestination,
    'petrol pump near me'
  );
  assert.equal(tryHandleNaturalVoiceTool('Emergency help', ctx)?.statusLabel, 'Emergency Dialer (112)');
  assert.equal(tryHandleNaturalVoiceTool('Copy karo mera office address', ctx)?.clipboardText, 'mera office address');
  assert.equal(tryHandleNaturalVoiceTool('Mom ka number batao', ctx)?.stage, 'ContactsNumberLookup');
  assert.equal(tryHandleNaturalVoiceTool('Shopping list clear karo', ctx)?.clearNotesCategory, 'shopping');
  assert.equal(tryHandleNaturalVoiceTool('Coin toss karo', ctx)?.stage, 'FunVoiceTools');
  assert.equal(tryHandleNaturalVoiceTool('Ek joke sunao', ctx)?.stage, 'FunVoiceTools');
});

test('never hijacks Call Ram or Play Store search with RAM diagnostics or media intent', () => {
  const ctx = {
    assistantName: 'Jarvis',
    lastSpokenReply: '',
    hardware: DEFAULT_HARDWARE_STATE,
    contacts: SEED_CONTACTS,
    notes: SEED_NOTES,
  };

  assert.equal(tryHandleNaturalVoiceTool('Call Ram', ctx), null);
  assert.equal(tryHandleNaturalVoiceTool('WhatsApp Ram hello', ctx), null);
  assert.equal(
    tryHandleNaturalVoiceTool('Play Store par Telegram search karo', ctx)?.stage,
    'PlayStoreSearchIntent'
  );
});

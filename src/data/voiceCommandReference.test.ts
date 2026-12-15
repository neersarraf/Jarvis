import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVoiceCommand } from '../engine/commandParser';
import {
  filterVoiceCommandReference,
  VOICE_COMMAND_REFERENCE,
} from './voiceCommandReference';

test('every Hinglish and English example in VOICE_COMMAND_REFERENCE parses to its expected command type', () => {
  assert.ok(VOICE_COMMAND_REFERENCE.length >= 12);

  for (const item of VOICE_COMMAND_REFERENCE) {
    const parsedHinglish = parseVoiceCommand(item.hinglishExample);
    assert.equal(
      parsedHinglish.type,
      item.expectedCommandType,
      `Hinglish example "${item.hinglishExample}" parsed as ${parsedHinglish.type} instead of ${item.expectedCommandType}`
    );

    const parsedEnglish = parseVoiceCommand(item.englishExample);
    assert.equal(
      parsedEnglish.type,
      item.expectedCommandType,
      `English example "${item.englishExample}" parsed as ${parsedEnglish.type} instead of ${item.expectedCommandType}`
    );
  }
});

test('filterVoiceCommandReference filters by category and bilingual search query', () => {
  const inboxItems = filterVoiceCommandReference(VOICE_COMMAND_REFERENCE, 'inbox', '');
  assert.ok(inboxItems.length >= 3);
  assert.ok(inboxItems.every((i) => i.category === 'inbox'));

  const hinglishSearch = filterVoiceCommandReference(VOICE_COMMAND_REFERENCE, 'all', 'gaana');
  assert.equal(hinglishSearch.length, 2);

  const englishSearch = filterVoiceCommandReference(VOICE_COMMAND_REFERENCE, 'all', 'Spotify');
  assert.equal(englishSearch.length, 1);
  assert.equal(englishSearch[0].id, 'open-app');

  const noMatch = filterVoiceCommandReference(VOICE_COMMAND_REFERENCE, 'calls', 'Spotify');
  assert.equal(noMatch.length, 0);
});

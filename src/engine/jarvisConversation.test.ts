import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildMoodMusicPlayback,
  buildNotificationSourceReply,
  buildPendingNotificationCountReply,
  DEFAULT_SIM_CONFIG,
  detectMusicMood,
  detectWakeWord,
  isCameraLaunchCommand,
  isMoodMusicPromptRequest,
  isNotificationSourceQuery,
  isPendingNotificationCheck,
  parseDirectOnlineSongRequest,
  resolveSimSelection,
} from './jarvisConversation';
import { SEED_INBOX } from './seedData';

test('detectWakeWord distinguishes Hey Jarvis wake-only from full commands', () => {
  const wakeOnly = detectWakeWord('Hey Jarvis!');
  assert.equal(wakeOnly.hasWakeWord, true);
  assert.equal(wakeOnly.isWakeOnly, true);
  assert.equal(wakeOnly.remainder, '');

  const withCommand = detectWakeWord('Hey Jarvis call Ram');
  assert.equal(withCommand.hasWakeWord, true);
  assert.equal(withCommand.isWakeOnly, false);
  assert.equal(withCommand.remainder, 'call Ram');
});

test('resolveSimSelection matches Personal and Office SIM labels in Hinglish & English', () => {
  const personal = resolveSimSelection('Personal SIM se lagao', DEFAULT_SIM_CONFIG);
  assert.deepEqual(personal, { slotIndex: 0, simLabel: 'Personal' });

  const office = resolveSimSelection('Office', DEFAULT_SIM_CONFIG);
  assert.deepEqual(office, { slotIndex: 1, simLabel: 'Office' });

  const sim2 = resolveSimSelection('SIM 2', { sim1Name: 'Home', sim2Name: 'Work' });
  assert.deepEqual(sim2, { slotIndex: 1, simLabel: 'Work' });
});

test('mood-based Hindi music prompts on generic play music and resolves online YouTube vs offline moods', () => {
  const prompt = isMoodMusicPromptRequest('Play the music');
  assert.equal(prompt.matched, true);

  assert.equal(detectMusicMood('Romantic mood hai'), 'romantic');
  assert.equal(detectMusicMood('Party dance gaana'), 'party');

  const onlineRomantic = buildMoodMusicPlayback('romantic', 'youtube_online');
  assert.equal(onlineRomantic.track.appLabel, 'YouTube Online');
  assert.ok(onlineRomantic.youtubeUrl?.startsWith('https://www.youtube.com/results?search_query='));

  const offlineLofi = buildMoodMusicPlayback('lofi', 'offline');
  assert.equal(offlineLofi.track.appLabel, 'Offline Music');
  assert.equal(offlineLofi.youtubeUrl, null);

  const directYt = parseDirectOnlineSongRequest('YouTube par Kesariya bajao');
  assert.ok(directYt);
  assert.equal(directYt.source, 'youtube_online');
  assert.equal(directYt.query, 'Kesariya');
});

test('camera launch and privacy-first 2-step pending notifications work cleanly', () => {
  assert.equal(isCameraLaunchCommand('Camera open karo'), true);
  assert.equal(isCameraLaunchCommand('Open camera'), true);

  assert.equal(isPendingNotificationCheck('Koi pending notification hai?'), true);
  assert.equal(isNotificationSourceQuery('Koi pending notification hai?'), false);

  const countReply = buildPendingNotificationCountReply(SEED_INBOX);
  assert.equal(countReply.unreadCount, 5);
  assert.ok(countReply.spokenReply.includes('Haan, 5 pending notifications'));
  assert.equal(countReply.spokenReply.includes('Priya'), false);

  assert.equal(isNotificationSourceQuery('Kiska notification hai?'), true);
  const sourceReply = buildNotificationSourceReply(SEED_INBOX);
  assert.deepEqual(sourceReply.sources, ['Gmail', 'WhatsApp', 'SMS', 'Phone (Missed Call)']);
  assert.equal(sourceReply.spokenReply.includes('dinner'), false);
  assert.ok(sourceReply.spokenReply.includes('WhatsApp'));
});

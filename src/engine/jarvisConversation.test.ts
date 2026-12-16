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
  isVideoRecordCommand,
  isVideoStopCommand,
  parseDirectOnlineSongRequest,
  resolveSimSelection,
  wantsFrontCamera,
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
  const directSongHi = parseDirectOnlineSongRequest('Kesariya song play karo');
  assert.ok(directSongHi);
  assert.equal(directSongHi.source, 'youtube_online');
  assert.equal(directSongHi.query, 'Kesariya');
});

test('video record, video stop, front camera, camera launch, and privacy-first 2-step pending notifications work cleanly', () => {
  assert.equal(isVideoRecordCommand('Video record karo'), true);
  assert.equal(isVideoRecordCommand('Front camera se video record karo'), true);
  assert.equal(wantsFrontCamera('Front camera se video record karo'), true);
  assert.equal(wantsFrontCamera('Selfie video banao'), true);
  assert.equal(wantsFrontCamera('Video record karo'), false);
  assert.equal(isVideoStopCommand('Video stop karo'), true);
  assert.equal(isVideoStopCommand('Recording band karo'), true);
  assert.equal(isVideoStopCommand('Save video'), true);
  assert.equal(isVideoRecordCommand('Video stop karo'), false);
  assert.equal(isVideoRecordCommand('Record video'), true);
  assert.equal(isVideoRecordCommand('Video camera kholo'), true);
  assert.equal(isCameraLaunchCommand('Video record karo'), false);
  assert.equal(isCameraLaunchCommand('Camera open karo'), true);
  assert.equal(isCameraLaunchCommand('Open camera'), true);

  assert.equal(isPendingNotificationCheck('Koi pending notification hai?'), true);
  assert.equal(isPendingNotificationCheck('Notifications padh ke batao'), false);
  assert.equal(isPendingNotificationCheck('Read my notifications'), false);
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

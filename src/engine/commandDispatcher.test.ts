import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchVoiceCommand } from './commandDispatcher';
import {
  DEFAULT_PERMISSIONS,
  SEED_ALARMS,
  SEED_APPS,
  SEED_CONTACTS,
  SEED_INBOX,
  SEED_MEDIA,
  SEED_REMINDERS,
} from './seedData';
import type { DeviceSnapshot, ExecutionContext } from './types';

function makeSnapshot(): DeviceSnapshot {
  return {
    contacts: SEED_CONTACTS,
    apps: SEED_APPS,
    inbox: SEED_INBOX,
    alarms: SEED_ALARMS,
    reminders: SEED_REMINDERS,
    media: SEED_MEDIA,
  };
}

function makeCtx(overrides: Partial<ExecutionContext> = {}): ExecutionContext {
  return {
    lockMode: 'unlocked',
    allowLockedCalls: true,
    allowLockedSms: false,
    allowLockedNotifications: false,
    isConfirmed: false,
    permissions: { ...DEFAULT_PERMISSIONS },
    ...overrides,
  };
}

test('blocks all voice commands during Direct Boot before first unlock', () => {
  const result = dispatchVoiceCommand(
    { type: 'MakeCall', recipientQuery: 'Mom' },
    makeCtx({ lockMode: 'direct_boot' }),
    makeSnapshot()
  );
  assert.equal(result.kind, 'RequiresUnlock');
});

test('requests confirmation before calling while securely locked, then places call when confirmed', () => {
  const first = dispatchVoiceCommand(
    { type: 'MakeCall', recipientQuery: 'Mom' },
    makeCtx({ lockMode: 'locked_secure', isConfirmed: false }),
    makeSnapshot()
  );
  assert.equal(first.kind, 'NeedsConfirmation');

  const second = dispatchVoiceCommand(
    { type: 'MakeCall', recipientQuery: 'Mom' },
    makeCtx({ lockMode: 'locked_secure', isConfirmed: true }),
    makeSnapshot()
  );
  assert.equal(second.kind, 'CallPlaced');
});

test('blocks reading unread emails while locked unless allowLockedNotifications is enabled', () => {
  const blocked = dispatchVoiceCommand(
    { type: 'ReadInbox', channel: 'gmail', unreadOnly: true },
    makeCtx({ lockMode: 'locked_secure', allowLockedNotifications: false }),
    makeSnapshot()
  );
  assert.equal(blocked.kind, 'RequiresUnlock');

  const allowed = dispatchVoiceCommand(
    { type: 'ReadInbox', channel: 'gmail', unreadOnly: true },
    makeCtx({ lockMode: 'locked_secure', allowLockedNotifications: true }),
    makeSnapshot()
  );
  assert.equal(allowed.kind, 'InboxRead');
  if (allowed.kind === 'InboxRead') {
    assert.equal(allowed.items.length, 2);
    assert.equal(allowed.items[0].senderName, 'Alex Rivera');
  }
});

test('requires Notification Access permission to read inbox or reply via RemoteInput', () => {
  const result = dispatchVoiceCommand(
    { type: 'ReadInbox', channel: 'all', unreadOnly: true },
    makeCtx({ permissions: { ...DEFAULT_PERMISSIONS, NOTIFICATION_LISTENER: false } }),
    makeSnapshot()
  );
  assert.equal(result.kind, 'PermissionMissing');
  if (result.kind === 'PermissionMissing') {
    assert.equal(result.permission, 'NOTIFICATION_LISTENER');
  }
});

test('confirms and dispatches RemoteInput inline reply to Priya WhatsApp notification', () => {
  const confirmStep = dispatchVoiceCommand(
    { type: 'ReplyMessage', senderQuery: 'Priya', message: '8 baje milte hain' },
    makeCtx({ isConfirmed: false }),
    makeSnapshot()
  );
  assert.equal(confirmStep.kind, 'NeedsConfirmation');

  const sent = dispatchVoiceCommand(
    { type: 'ReplyMessage', senderQuery: 'Priya', message: '8 baje milte hain' },
    makeCtx({ isConfirmed: true }),
    makeSnapshot()
  );
  assert.equal(sent.kind, 'MessageReplied');
  if (sent.kind === 'MessageReplied') {
    assert.equal(sent.via, 'RemoteInput');
    assert.equal(sent.targetItem.senderName, 'Priya Nair');
  }
});

test('aggregates Morning Briefing counts accurately when unlocked', () => {
  const result = dispatchVoiceCommand(
    { type: 'MorningBriefing' },
    makeCtx(),
    makeSnapshot()
  );
  assert.equal(result.kind, 'BriefingReady');
  if (result.kind === 'BriefingReady') {
    assert.equal(result.briefing.unreadEmails.length, 2);
    assert.equal(result.briefing.unreadMessages.length, 2);
    assert.equal(result.briefing.missedCalls.length, 1);
  }
});

test('allows Alarms, Reminders, and Media Controls even when securely locked', () => {
  const alarmRes = dispatchVoiceCommand(
    { type: 'SetAlarm', time24: '06:30', label: 'Morning Run' },
    makeCtx({ lockMode: 'locked_secure' }),
    makeSnapshot()
  );
  assert.equal(alarmRes.kind, 'AlarmScheduled');

  const mediaRes = dispatchVoiceCommand(
    { type: 'MediaControl', action: 'next' },
    makeCtx({ lockMode: 'locked_secure' }),
    makeSnapshot()
  );
  assert.equal(mediaRes.kind, 'MediaUpdated');
  if (mediaRes.kind === 'MediaUpdated') {
    assert.equal(mediaRes.nextPlaying, true);
    assert.equal(mediaRes.nextTrackIndex, 1);
  }
});

test('blocks direct emergency calls without CALL_PRIVILEGED system permission', () => {
  const result = dispatchVoiceCommand(
    { type: 'MakeCall', recipientQuery: '911' },
    makeCtx(),
    makeSnapshot()
  );
  assert.equal(result.kind, 'Error');
  assert.match(result.spokenResponse, /CALL_PRIVILEGED/);
});

test('resolves Devanagari and slightly misspelled contact names via fuzzy matching', () => {
  const ramDev = dispatchVoiceCommand(
    { type: 'MakeCall', recipientQuery: 'राम' },
    makeCtx(),
    makeSnapshot()
  );
  assert.equal(ramDev.kind, 'CallPlaced');
  if (ramDev.kind === 'CallPlaced') {
    assert.equal(ramDev.contact.displayName, 'Ram Sharma');
  }

  const momDev = dispatchVoiceCommand(
    { type: 'MakeCall', recipientQuery: 'मम्मी' },
    makeCtx(),
    makeSnapshot()
  );
  assert.equal(momDev.kind, 'CallPlaced');
  if (momDev.kind === 'CallPlaced') {
    assert.equal(momDev.contact.displayName, 'Mom');
  }

  const typoRam = dispatchVoiceCommand(
    { type: 'MakeCall', recipientQuery: 'Ramm' },
    makeCtx(),
    makeSnapshot()
  );
  assert.equal(typoRam.kind, 'CallPlaced');
  if (typoRam.kind === 'CallPlaced') {
    assert.equal(typoRam.contact.displayName, 'Ram Sharma');
  }

  const typoPriya = dispatchVoiceCommand(
    { type: 'MakeCall', recipientQuery: 'Priy' },
    makeCtx(),
    makeSnapshot()
  );
  assert.equal(typoPriya.kind, 'CallPlaced');
  if (typoPriya.kind === 'CallPlaced') {
    assert.equal(typoPriya.contact.displayName, 'Priya Nair');
  }
});

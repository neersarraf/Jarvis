import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceCommand } from './commandParser';

test('parses call commands in English and Hinglish', () => {
  assert.deepEqual(parseVoiceCommand('Call Mom'), {
    type: 'MakeCall',
    recipientQuery: 'Mom',
  });
  assert.deepEqual(parseVoiceCommand('Jarvis, Alex ko call laga do'), {
    type: 'MakeCall',
    recipientQuery: 'Alex',
  });
});

test('prioritizes WhatsApp commands over generic SMS message syntax', () => {
  assert.deepEqual(
    parseVoiceCommand('Send WhatsApp message to Priya saying Dinner at 8'),
    {
      type: 'SendWhatsApp',
      recipientQuery: 'Priya',
      message: 'Dinner at 8',
    }
  );
});

test('parses Hinglish and English inbox reading and reply commands', () => {
  assert.deepEqual(
    parseVoiceCommand('Mere unread mails padh ke batao kiska mail hai'),
    {
      type: 'ReadInbox',
      channel: 'gmail',
      senderQuery: undefined,
      unreadOnly: true,
    }
  );

  assert.deepEqual(parseVoiceCommand('Priya ka WhatsApp message padho'), {
    type: 'ReadInbox',
    channel: 'whatsapp',
    senderQuery: 'Priya',
    unreadOnly: false,
  });

  assert.deepEqual(parseVoiceCommand('Priya ko reply karo ok 8 baje milte hain'), {
    type: 'ReplyMessage',
    senderQuery: 'Priya',
    channel: 'auto',
    message: 'ok 8 baje milte hain',
  });
});

test('parses morning briefing, alarms, reminders, media controls, and Hinglish confirmations', () => {
  assert.deepEqual(parseVoiceCommand('Jarvis, morning briefing sunao'), {
    type: 'MorningBriefing',
  });
  assert.deepEqual(parseVoiceCommand('Subah 6:30 ka alarm laga do'), {
    type: 'SetAlarm',
    time24: '06:30',
    label: 'Voice Alarm',
  });
  assert.deepEqual(parseVoiceCommand('5 baje medicine ka reminder set karo'), {
    type: 'AddReminder',
    timeLabel: '5 baje',
    title: 'medicine',
  });
  assert.deepEqual(parseVoiceCommand('Music play karo'), {
    type: 'MediaControl',
    action: 'play',
  });
  assert.deepEqual(parseVoiceCommand('haan'), { type: 'ConfirmAction' });
  assert.deepEqual(parseVoiceCommand('nahi'), { type: 'CancelAction' });
});

test('parses Yes Boss bataiye wake reply, Hinglish open-app, and read notifications', () => {
  assert.deepEqual(parseVoiceCommand('Hey Jarvis'), {
    type: 'ConversationalReply',
    replyText: 'Yes Boss, bataiye',
  });
  assert.deepEqual(parseVoiceCommand('YouTube open karo'), {
    type: 'OpenApp',
    appNameQuery: 'YouTube',
  });
  assert.deepEqual(parseVoiceCommand('WhatsApp khol do'), {
    type: 'OpenApp',
    appNameQuery: 'WhatsApp',
  });
  assert.deepEqual(parseVoiceCommand('Notifications padh ke batao'), {
    type: 'ReadInbox',
    channel: 'all',
    senderQuery: undefined,
    unreadOnly: true,
  });
  assert.deepEqual(parseVoiceCommand('राम को कॉल लगाओ'), {
    type: 'MakeCall',
    recipientQuery: 'राम',
  });
  assert.deepEqual(parseVoiceCommand('Speaker par Ram ko call lagao'), {
    type: 'MakeCall',
    recipientQuery: 'Ram',
  });
});

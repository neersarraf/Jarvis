import type { VoiceCommand } from './types';

const POLITE_PREFIX =
  /^(?:jarvis[,\s]+|hey jarvis[,\s]+|please|hey|ok|okay|can you|could you|would you|bhai|suno)\s+/i;

const CONFIRM_SET = new Set([
  'yes',
  'yeah',
  'yep',
  'confirm',
  'send it',
  'do it',
  'proceed',
  'go ahead',
  'haan',
  'han',
  'haa',
  'bhej do',
  'kar do',
  'thik hai',
  'theek hai',
]);

const CANCEL_SET = new Set([
  'no',
  'nope',
  'cancel',
  'stop',
  'never mind',
  'nevermind',
  'abort',
  'nahi',
  'na',
  'mat bhejo',
  'rehne do',
]);

const CALL_REGEX = /^(?:call|dial|phone|ring)(?:\s+lagao|\s+karo)?\s+(.+)$/i;
const CALL_HINGLISH_REGEX =
  /^(.+?)\s+ko\s+(?:call|phone)\s+(?:lagao|laga do|karo|kar do|milao|mila do)$/i;
const CALL_DEVANAGARI_REGEX =
  /^(.+?)\s+को\s+(?:कॉल|फोन|फ़ोन)\s*(?:लगाओ|लगा\s*दो|करो|कर\s*दो|मिलाओ|मिला\s*दो)?$/i;

function cleanCallRecipient(raw: string): string {
  return raw
    .replace(
      /(?:\b(?:on\s+)?(?:loud)?speaker(?:\s+par|\s+pe|\s+mein|\s+me)?\b|स्पीकर\s*(?:पर|पे)?)/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

const WHATSAPP_REGEX =
  /^(?:send\s+(?:a\s+)?)?whatsapp(?:\s+message)?\s+(?:to\s+)?(.+?)\s+(?:saying|that|message|:)\s+(.+)$/i;
const WHATSAPP_SHORT_REGEX = /^whatsapp\s+(?:to\s+)?(\S+)\s+(.+)$/i;

const SMS_REGEX =
  /^(?:send\s+(?:an?\s+)?(?:sms|text|message)|text|message)\s+(?:to\s+)?(.+?)\s+(?:saying|that|message|:)\s+(.+)$/i;
const SMS_SHORT_REGEX = /^(?:text|sms)\s+(?:to\s+)?(\S+)\s+(.+)$/i;

const OPEN_APP_REGEX = /^(?:open|launch|start)\s+(?:the\s+)?(.+?)(?:\s+app)?$/i;
const OPEN_APP_HINGLISH_REGEX =
  /^(.+?)\s+(?:app\s+)?(?:kholo|khol do|open karo|open kar do|chalu karo|chalao)$/i;

const REPLY_REGEX =
  /^reply\s+(?:to\s+)?(.+?)(?:'s\s+(?:mail|email|whatsapp|sms|message))?\s+(?:saying|that|with|:)\s+(.+)$/i;
const REPLY_HINGLISH_REGEX =
  /^(.+?)\s+(?:ke\s+(?:mail|email|whatsapp|sms|message)\s+ka|ko)\s+reply\s+(?:karo|kar do)\s+(?:ki\s+)?(.+)$/i;

const BRIEFING_REGEX = /\b(morning briefing|daily briefing|briefing|aaj ka update|summary sunao)\b/i;

const ALARM_REGEX =
  /(?:alarm|wake me).*?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i;
const ALARM_HINGLISH_REGEX =
  /(?:subah|shaam|raat)?\s*(\d{1,2})(?::(\d{2}))?\s*(?:baje|am|pm)?\s*(?:ka\s+)?alarm/i;

const REMINDER_REGEX =
  /^(?:remind me|set (?:a )?reminder|add reminder)\s+(?:at\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s+)?(?:to\s+)?(.+)$/i;
const REMINDER_HINGLISH_REGEX =
  /^(?:(\d{1,2}(?::\d{2})?\s*(?:baje|am|pm)?)\s+)?(.+?)\s+ka\s+reminder\s+(?:set karo|laga do|lagao)$/i;

const MEDIA_PLAY_REGEX =
  /\b(play (?:the )?music|resume music|music play|gaana bajao|gana bajao|gaana play|gana play|song play karo|youtube par .+ bajao|play .+ on youtube)\b/i;
const MEDIA_PAUSE_REGEX = /\b(pause music|stop music|music band|gaana roko|gana roko|music pause)\b/i;
const MEDIA_NEXT_REGEX = /\b(next track|next song|agla gaana|agla gana|skip track)\b/i;
const MEDIA_PREV_REGEX = /\b(previous track|previous song|pichla gaana|pichla gana)\b/i;

function normalizeTime24(hourStr: string, minStr?: string, meridiem?: string, hint?: string): string {
  let hour = Number.parseInt(hourStr, 10);
  const minute = minStr ? Number.parseInt(minStr, 10) : 0;
  const lowerMer = meridiem?.toLowerCase();
  const lowerHint = hint?.toLowerCase() ?? '';

  if (lowerMer === 'pm' && hour < 12) hour += 12;
  else if (lowerMer === 'am' && hour === 12) hour = 0;
  else if (!lowerMer && (lowerHint.includes('shaam') || lowerHint.includes('raat')) && hour < 12) {
    hour += 12;
  }

  hour = Math.max(0, Math.min(23, hour));
  const safeMin = Math.max(0, Math.min(59, minute));
  return `${String(hour).padStart(2, '0')}:${String(safeMin).padStart(2, '0')}`;
}

/**
 * Deterministic Hinglish + English parser used both for instant unit-tested dispatch
 * and as a structured command extractor when running offline/local mode.
 */
export function parseVoiceCommand(rawInput: string): VoiceCommand {
  if (/^(?:hey\s+|ok\s+|okay\s+|hello\s+|hi\s+)?(?:jarvis|friday)[,!?.]*$/i.test(rawInput.trim())) {
    return { type: 'ConversationalReply', replyText: 'Yes Boss, bataiye' };
  }
  const normalized = rawInput.trim().replace(POLITE_PREFIX, '').trim();
  if (!normalized) {
    return { type: 'Unknown', rawText: rawInput };
  }

  const lower = normalized.toLowerCase();

  if (CONFIRM_SET.has(lower)) return { type: 'ConfirmAction' };
  if (CANCEL_SET.has(lower)) return { type: 'CancelAction' };

  if (BRIEFING_REGEX.test(normalized)) {
    return { type: 'MorningBriefing' };
  }

  // Media playback controls
  if (MEDIA_PLAY_REGEX.test(normalized)) return { type: 'MediaControl', action: 'play' };
  if (MEDIA_PAUSE_REGEX.test(normalized)) return { type: 'MediaControl', action: 'pause' };
  if (MEDIA_NEXT_REGEX.test(normalized)) return { type: 'MediaControl', action: 'next' };
  if (MEDIA_PREV_REGEX.test(normalized)) return { type: 'MediaControl', action: 'previous' };

  // Voice replies (English & Hinglish)
  const replyEn = normalized.match(REPLY_REGEX);
  if (replyEn) {
    return {
      type: 'ReplyMessage',
      senderQuery: replyEn[1].trim(),
      channel: 'auto',
      message: replyEn[2].trim(),
    };
  }
  const replyHi = normalized.match(REPLY_HINGLISH_REGEX);
  if (replyHi) {
    return {
      type: 'ReplyMessage',
      senderQuery: replyHi[1].trim(),
      channel: 'auto',
      message: replyHi[2].trim(),
    };
  }

  // Read Inbox (emails / messages / WhatsApp / SMS / missed calls / pending notifications)
  if (
    /\b(read|check|padh|padho|sunao|batao|kiska|unread|inbox|pending|koi|any|which)\b/i.test(
      normalized
    ) &&
    /\b(mail|mails|email|emails|gmail|message|messages|msg|whatsapp|sms|missed call|notification|notifications)\b/i.test(
      normalized
    )
  ) {
    let channel: 'all' | 'gmail' | 'whatsapp' | 'sms' | 'missed_call' = 'all';
    if (/\b(mail|mails|email|emails|gmail)\b/i.test(normalized)) channel = 'gmail';
    else if (/\bwhatsapp\b/i.test(normalized)) channel = 'whatsapp';
    else if (/\bsms\b/i.test(normalized)) channel = 'sms';
    else if (/\bmissed call\b/i.test(normalized)) channel = 'missed_call';

    const senderHi = normalized.match(/^([a-zA-Z]+)\s+ka\s+(?:mail|email|whatsapp|sms|message)/i);
    const senderEn = normalized.match(
      /(?:from\s+([a-zA-Z]+)|([a-zA-Z]+)'s\s+(?:mail|email|whatsapp|sms|message))/i
    );
    const senderQuery = senderHi?.[1] ?? senderEn?.[1] ?? senderEn?.[2];

    return {
      type: 'ReadInbox',
      channel,
      senderQuery: senderQuery?.trim(),
      unreadOnly: /\bunread\b/i.test(normalized) || !senderQuery,
    };
  }

  // Alarms
  const alarmMatch = normalized.match(ALARM_HINGLISH_REGEX) ?? normalized.match(ALARM_REGEX);
  if (alarmMatch && /\b(alarm|wake)\b/i.test(normalized)) {
    const time24 = normalizeTime24(alarmMatch[1], alarmMatch[2], alarmMatch[3], normalized);
    return { type: 'SetAlarm', time24, label: 'Voice Alarm' };
  }

  // Reminders
  const remEn = normalized.match(REMINDER_REGEX);
  if (remEn) {
    return {
      type: 'AddReminder',
      timeLabel: remEn[1]?.trim() || 'Today',
      title: remEn[2].trim(),
    };
  }
  const remHi = normalized.match(REMINDER_HINGLISH_REGEX);
  if (remHi) {
    return {
      type: 'AddReminder',
      timeLabel: remHi[1]?.trim() || 'Today',
      title: remHi[2].trim(),
    };
  }

  // Hinglish open-app ("WhatsApp khol do", "YouTube open karo") BEFORE short WhatsApp regex
  const appHiMatch = normalized.match(OPEN_APP_HINGLISH_REGEX);
  if (appHiMatch) {
    return { type: 'OpenApp', appNameQuery: appHiMatch[1].trim() };
  }

  // WhatsApp BEFORE generic SMS/text
  const waMatch = normalized.match(WHATSAPP_REGEX) ?? normalized.match(WHATSAPP_SHORT_REGEX);
  if (waMatch) {
    return {
      type: 'SendWhatsApp',
      recipientQuery: waMatch[1].trim(),
      message: waMatch[2].trim(),
    };
  }

  const smsMatch = normalized.match(SMS_REGEX) ?? normalized.match(SMS_SHORT_REGEX);
  if (smsMatch) {
    return {
      type: 'SendSms',
      recipientQuery: smsMatch[1].trim(),
      message: smsMatch[2].trim(),
    };
  }

  const callMatch =
    normalized.match(CALL_REGEX) ??
    normalized.match(CALL_HINGLISH_REGEX) ??
    normalized.match(CALL_DEVANAGARI_REGEX);
  if (callMatch) {
    return { type: 'MakeCall', recipientQuery: cleanCallRecipient(callMatch[1]) };
  }

  const appMatch = normalized.match(OPEN_APP_REGEX);
  if (appMatch) {
    return { type: 'OpenApp', appNameQuery: appMatch[1].trim() };
  }

  return { type: 'Unknown', rawText: rawInput };
}

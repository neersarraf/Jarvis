import type {
  DeviceLockMode,
  DeviceSnapshot,
  MediaActionType,
  VoiceCommand,
} from '../engine/types';

export interface JarvisApiResponse {
  command: VoiceCommand;
  spokenReply: string;
}

interface RawGeminiIntent {
  intent?: string;
  recipientOrSender?: string;
  channel?: string;
  messageBody?: string;
  appName?: string;
  time24?: string;
  reminderTime?: string;
  titleOrLabel?: string;
  mediaAction?: string;
  unreadOnly?: boolean;
  spokenReply?: string;
}

function mapGeminiResultToCommand(raw: RawGeminiIntent, originalUtterance: string): VoiceCommand {
  const intent = (raw.intent ?? '').trim();
  const recipient = (raw.recipientOrSender ?? '').trim();
  const message = (raw.messageBody ?? '').trim();
  const appName = (raw.appName ?? '').trim();
  const channelRaw = (raw.channel ?? 'all').toLowerCase();

  switch (intent) {
    case 'ReadInbox': {
      const channel =
        channelRaw === 'gmail' ||
        channelRaw === 'whatsapp' ||
        channelRaw === 'sms' ||
        channelRaw === 'missed_call'
          ? channelRaw
          : 'all';
      return {
        type: 'ReadInbox',
        channel,
        senderQuery: recipient || undefined,
        unreadOnly: Boolean(raw.unreadOnly),
      };
    }
    case 'ReplyMessage': {
      const channel =
        channelRaw === 'gmail' || channelRaw === 'whatsapp' || channelRaw === 'sms'
          ? channelRaw
          : 'auto';
      if (!recipient || !message) {
        return {
          type: 'ConversationalReply',
          replyText:
            raw.spokenReply ||
            'Kisko aur kya reply bhejna hai? Naam aur message dono boliye.',
        };
      }
      return { type: 'ReplyMessage', senderQuery: recipient, channel, message };
    }
    case 'MorningBriefing':
      return { type: 'MorningBriefing' };
    case 'SetAlarm':
      return {
        type: 'SetAlarm',
        time24: (raw.time24 ?? '').trim() || '07:00',
        label: (raw.titleOrLabel ?? '').trim() || 'Voice Alarm',
      };
    case 'AddReminder':
      return {
        type: 'AddReminder',
        timeLabel: (raw.reminderTime ?? '').trim() || 'Today',
        title: (raw.titleOrLabel ?? '').trim() || message || 'Voice Reminder',
      };
    case 'MediaControl': {
      const m = (raw.mediaAction ?? 'toggle').toLowerCase();
      const action: MediaActionType =
        m === 'play' || m === 'pause' || m === 'next' || m === 'previous' ? m : 'toggle';
      return { type: 'MediaControl', action };
    }
    case 'MakeCall':
      return recipient
        ? { type: 'MakeCall', recipientQuery: recipient }
        : {
            type: 'ConversationalReply',
            replyText: raw.spokenReply || 'Kisko call lagana hai?',
          };
    case 'SendSms':
      return recipient && message
        ? { type: 'SendSms', recipientQuery: recipient, message }
        : {
            type: 'ConversationalReply',
            replyText: raw.spokenReply || 'SMS ke liye recipient aur message boliye.',
          };
    case 'SendWhatsApp':
      return recipient && message
        ? { type: 'SendWhatsApp', recipientQuery: recipient, message }
        : {
            type: 'ConversationalReply',
            replyText: raw.spokenReply || 'WhatsApp ke liye naam aur message boliye.',
          };
    case 'OpenApp':
      return appName
        ? { type: 'OpenApp', appNameQuery: appName }
        : {
            type: 'ConversationalReply',
            replyText: raw.spokenReply || 'Kaunsa app open karna hai?',
          };
    case 'ConfirmAction':
      return { type: 'ConfirmAction' };
    case 'CancelAction':
      return { type: 'CancelAction' };
    case 'ConversationalReply':
      return {
        type: 'ConversationalReply',
        replyText:
          raw.spokenReply ||
          'Main sun raha hoon. Aap call, SMS, WhatsApp, unread mails, ya alarm ke baare me bol sakte hain.',
      };
    default:
      return { type: 'Unknown', rawText: originalUtterance };
  }
}

export async function converseWithJarvis(params: {
  utterance: string;
  lockMode: DeviceLockMode;
  hasPendingConfirmation: boolean;
  recentTurns: { utterance: string; reply: string }[];
  snapshot: DeviceSnapshot;
  greetingPrefix: string;
  greetingMode: string;
  assistantName: string;
  assistantGender: 'male' | 'female';
}): Promise<JarvisApiResponse> {
  const response = await fetch('/api/assistant/converse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      utterance: params.utterance,
      lockMode: params.lockMode,
      hasPendingConfirmation: params.hasPendingConfirmation,
      greetingPrefix: params.greetingPrefix,
      greetingMode: params.greetingMode,
      assistantName: params.assistantName,
      assistantGender: params.assistantGender,
      recentTurns: params.recentTurns.slice(0, 4),
      deviceContext: {
        contacts: params.snapshot.contacts.map((c) => ({
          name: c.displayName,
          hasWhatsApp: c.hasWhatsApp,
          relation: c.relation,
        })),
        inbox: params.snapshot.inbox.slice(0, 8).map((m) => ({
          channel: m.channel,
          sender: m.senderName,
          subject: m.subject ?? '',
          body: m.body.slice(0, 140),
          unread: m.unread,
          time: m.timestamp,
        })),
        apps: params.snapshot.apps.map((a) => a.label),
        utilities: {
          alarms: params.snapshot.alarms.map((a) => `${a.time24} ${a.label} (${a.enabled ? 'on' : 'off'})`),
          reminders: params.snapshot.reminders
            .filter((r) => !r.completed)
            .map((r) => `${r.timeLabel}: ${r.title}`),
          media: {
            isPlaying: params.snapshot.media.isPlaying,
            track: params.snapshot.media.tracks[params.snapshot.media.trackIndex]?.title,
          },
        },
      },
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: RawGeminiIntent;
    error?: string;
  };

  if (!response.ok || !payload.ok || !payload.result) {
    throw new Error(payload.error || `Assistant request failed (${response.status}).`);
  }

  return {
    command: mapGeminiResultToCommand(payload.result, params.utterance),
    spokenReply: (payload.result.spokenReply ?? '').trim(),
  };
}

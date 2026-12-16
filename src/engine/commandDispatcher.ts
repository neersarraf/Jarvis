import type {
  ActionResult,
  ContactRecord,
  DeviceSnapshot,
  ExecutionContext,
  InboxItem,
  InstalledAppRecord,
  PipelineStep,
  VoiceCommand,
} from './types';

const EMERGENCY_NUMBERS = new Set(['911', '112', '999', '000']);

const DEVANAGARI_ALIAS_MAP: Record<string, string> = {
  'राम': 'ram',
  'मम्मी': 'mom',
  'माँ': 'mom',
  'मां': 'mom',
  'ममी': 'mom',
  'पापा': 'papa',
  'डैड': 'dad',
  'प्रिया': 'priya',
  'राहुल': 'rahul',
  'अलेक्स': 'alex',
  'रोहन': 'rohan',
  'नेहा': 'neha',
  'अमित': 'amit',
  'दीदी': 'didi',
  'भाई': 'bhai',
};

const DEVANAGARI_CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd',
  'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y',
  'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};

const DEVANAGARI_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ए': 'e', 'ऐ': 'ai',
  'ओ': 'o', 'औ': 'au', 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e',
  'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ं': 'n', 'ँ': 'n', '्': '',
};

export function transliterateDevanagariQuery(input: string): string {
  const trimmed = input.trim();
  if (!/[\u0900-\u097F]/.test(trimmed)) return trimmed.toLowerCase();

  let replaced = trimmed;
  for (const [dev, latin] of Object.entries(DEVANAGARI_ALIAS_MAP)) {
    replaced = replaced.replaceAll(dev, latin);
  }
  if (!/[\u0900-\u097F]/.test(replaced)) return replaced.toLowerCase();

  let out = '';
  for (let i = 0; i < replaced.length; i++) {
    const ch = replaced[i];
    if (DEVANAGARI_CONSONANTS[ch]) {
      out += DEVANAGARI_CONSONANTS[ch];
      const next = replaced[i + 1];
      if (next && !DEVANAGARI_VOWELS[next] && next !== ' ' && DEVANAGARI_CONSONANTS[next]) {
        out += 'a';
      }
    } else if (DEVANAGARI_VOWELS[ch] !== undefined) {
      out += DEVANAGARI_VOWELS[ch];
    } else {
      out += ch;
    }
  }
  return out.toLowerCase().trim();
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function resolveContact(
  query: string,
  contacts: ContactRecord[]
): ContactRecord | null {
  const trimmed = query.trim();
  const digits = trimmed.replace(/[^0-9+]/g, '');
  const numericCount = digits.replace(/\D/g, '').length;

  if (numericCount >= 3 && !/[a-zA-Z\u0900-\u097F]/.test(trimmed)) {
    return {
      id: `raw-${digits}`,
      displayName: trimmed,
      phoneNumber: digits,
      e164Digits: digits.replace(/\D/g, ''),
      email: '',
      hasWhatsApp: true,
      relation: 'Spoken Number',
    };
  }

  const lowerQuery = transliterateDevanagariQuery(trimmed);
  if (!lowerQuery) return null;

  let best: ContactRecord | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const contact of contacts) {
    const lowerName = contact.displayName.toLowerCase();
    const parts = lowerName.split(/\s+/);
    let score = Number.POSITIVE_INFINITY;

    if (lowerName === lowerQuery) score = 0;
    else if (lowerName.startsWith(lowerQuery)) score = 1;
    else if (parts.some((part) => part === lowerQuery)) score = 1;
    else if (lowerName.includes(lowerQuery)) score = 2;
    else {
      const maxAllowed = lowerQuery.length <= 4 ? 1 : 2;
      const dist = Math.min(
        levenshteinDistance(lowerName, lowerQuery),
        ...parts.map((part) => levenshteinDistance(part, lowerQuery))
      );
      if (dist <= maxAllowed) {
        score = 3 + dist;
      }
    }

    if (score < bestScore) {
      bestScore = score;
      best = contact;
      if (score === 0) break;
    }
  }

  return best;
}

export function resolveInstalledApp(
  query: string,
  apps: InstalledAppRecord[]
): InstalledAppRecord | null {
  const lowerQuery = query.trim().toLowerCase();
  let best: InstalledAppRecord | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const app of apps) {
    const lowerLabel = app.label.toLowerCase();
    let score = Number.POSITIVE_INFINITY;

    if (lowerLabel === lowerQuery) score = 0;
    else if (lowerLabel.startsWith(lowerQuery)) score = 1;
    else if (lowerLabel.includes(lowerQuery)) score = 2;

    if (score < bestScore) {
      bestScore = score;
      best = app;
      if (score === 0) break;
    }
  }

  return best;
}

function findInboxMatch(
  inbox: InboxItem[],
  senderQuery: string,
  channel?: 'auto' | 'gmail' | 'whatsapp' | 'sms'
): InboxItem | null {
  const q = senderQuery.trim().toLowerCase();
  const candidates = inbox.filter((item) => {
    if (item.channel === 'missed_call') return false;
    if (channel && channel !== 'auto' && item.channel !== channel) return false;
    return (
      item.senderName.toLowerCase().includes(q) ||
      item.senderAddress.toLowerCase().includes(q)
    );
  });

  // Prefer unread items first, then latest match
  return candidates.find((c) => c.unread) ?? candidates[0] ?? null;
}

/**
 * Pure Android VoiceInteractionSession + NotificationListenerService + CommandDispatcher engine.
 */
export function dispatchVoiceCommand(
  command: VoiceCommand,
  ctx: ExecutionContext,
  snapshot: DeviceSnapshot,
  aiSpokenOverride?: string
): ActionResult {
  const steps: PipelineStep[] = [];
  const { contacts, apps, inbox, alarms, reminders, media } = snapshot;

  // 1. Default Assistant Role check
  if (!ctx.permissions.ROLE_ASSISTANT) {
    steps.push({
      stage: 'RoleManager.ROLE_ASSISTANT',
      outcome: 'blocked',
      detail: 'App is not set as Default Digital Assistant; VoiceInteractionService is not bound.',
    });
    return {
      kind: 'PermissionMissing',
      permission: 'ROLE_ASSISTANT',
      spokenResponse: 'Set VoiceAssist as your Default Digital Assistant in Settings first.',
      steps,
    };
  }
  steps.push({
    stage: 'VoiceInteractionSession',
    outcome: 'pass',
    detail:
      ctx.lockMode === 'unlocked'
        ? 'Session active via SHOW_WITH_ASSIST.'
        : 'Session mounted over Keyguard (supportsLaunchVoiceAssistFromKeyguard=true).',
  });

  // 2. Direct Boot check
  if (ctx.lockMode === 'direct_boot') {
    steps.push({
      stage: 'UserManager.isUserUnlocked',
      outcome: 'blocked',
      detail: 'Direct Boot active: ContactsContract & notification content are encrypted.',
    });
    return {
      kind: 'RequiresUnlock',
      spokenResponse: 'Phone abhi restart hua hai. Pehle ek baar unlock kijiye.',
      steps,
    };
  }

  // 3. Microphone permission check
  if (!ctx.permissions.RECORD_AUDIO) {
    steps.push({
      stage: 'RECORD_AUDIO',
      outcome: 'blocked',
      detail: 'SpeechRecognizer blocked: RECORD_AUDIO runtime permission denied.',
    });
    return {
      kind: 'PermissionMissing',
      permission: 'RECORD_AUDIO',
      spokenResponse: 'Please grant Microphone permission to use voice commands.',
      steps,
    };
  }

  const isLocked = ctx.lockMode === 'locked_secure';

  switch (command.type) {
    case 'ReadInbox': {
      steps.push({
        stage: 'Intent Router',
        outcome: 'pass',
        detail: `ReadInbox (channel=${command.channel}${command.senderQuery ? `, sender="${command.senderQuery}"` : ''})`,
      });

      if (!ctx.permissions.NOTIFICATION_LISTENER) {
        steps.push({
          stage: 'NotificationListenerService',
          outcome: 'blocked',
          detail: 'BIND_NOTIFICATION_LISTENER_SERVICE not granted in Settings > Notification Access.',
        });
        return {
          kind: 'PermissionMissing',
          permission: 'NOTIFICATION_LISTENER',
          spokenResponse:
            'Notification Access enable kijiye taaki main aapke emails aur messages padh sakoon.',
          steps,
        };
      }

      if (isLocked && !ctx.allowLockedNotifications) {
        steps.push({
          stage: 'Lock-Screen Privacy Policy',
          outcome: 'blocked',
          detail: 'allowLockedNotifications=false protects private mail and message bodies while locked.',
        });
        return {
          kind: 'RequiresUnlock',
          spokenResponse:
            'Privacy ke liye phone unlock kijiye, ya settings me Read Notifications While Locked on kijiye.',
          steps,
        };
      }

      const filtered = inbox.filter((item) => {
        if (command.channel !== 'all' && item.channel !== command.channel) return false;
        if (command.senderQuery) {
          const sq = command.senderQuery.toLowerCase();
          if (!item.senderName.toLowerCase().includes(sq)) return false;
        }
        if (command.unreadOnly && !item.unread) return false;
        return true;
      });

      const channelLabel =
        command.channel === 'gmail'
          ? 'Gmail'
          : command.channel === 'whatsapp'
            ? 'WhatsApp'
            : command.channel === 'sms'
              ? 'SMS'
              : command.channel === 'missed_call'
                ? 'Missed Calls'
                : 'Inbox';

      steps.push({
        stage: 'NotificationListenerService',
        outcome: 'pass',
        detail: `Retrieved ${filtered.length} matching notification(s) from active StatusBarNotification cache.`,
      });

      if (filtered.length === 0) {
        return {
          kind: 'InboxRead',
          items: [],
          channelLabel,
          spokenResponse:
            aiSpokenOverride ||
            (command.senderQuery
              ? `${command.senderQuery} ka koi naya message ya mail nahi mila.`
              : `Aapke ${channelLabel} me koi unread message nahi hai.`),
          steps,
        };
      }

      const readout = filtered
        .slice(0, 3)
        .map((item) =>
          item.channel === 'gmail'
            ? `${item.senderName} ka mail hai, subject "${item.subject}": ${item.body}`
            : `${item.senderName} ka ${item.channel.toUpperCase()} message hai: "${item.body}"`
        )
        .join(' ');

      return {
        kind: 'InboxRead',
        items: filtered,
        channelLabel,
        spokenResponse:
          aiSpokenOverride ||
          `Aapke ${filtered.length} ${channelLabel} update hain. ${readout}`,
        steps,
      };
    }

    case 'ReplyMessage': {
      steps.push({
        stage: 'Intent Router',
        outcome: 'pass',
        detail: `ReplyMessage -> sender="${command.senderQuery}", channel=${command.channel ?? 'auto'}`,
      });

      if (!ctx.permissions.NOTIFICATION_LISTENER) {
        steps.push({
          stage: 'NotificationListenerService',
          outcome: 'blocked',
          detail: 'RemoteInput inline reply requires Notification Access.',
        });
        return {
          kind: 'PermissionMissing',
          permission: 'NOTIFICATION_LISTENER',
          spokenResponse: 'Inline reply bhejne ke liye Notification Access grant kijiye.',
          steps,
        };
      }

      if (isLocked && !ctx.allowLockedNotifications) {
        steps.push({
          stage: 'Lock-Screen Privacy Policy',
          outcome: 'blocked',
          detail: 'Replying from lock screen is blocked when allowLockedNotifications=false.',
        });
        return {
          kind: 'RequiresUnlock',
          spokenResponse: 'Reply bhejne ke liye phone unlock kijiye.',
          steps,
        };
      }

      const targetItem = findInboxMatch(inbox, command.senderQuery, command.channel);
      if (!targetItem) {
        steps.push({
          stage: 'Notification Cache',
          outcome: 'warn',
          detail: `No active notification found from "${command.senderQuery}".`,
        });
        return {
          kind: 'Error',
          spokenResponse: `${command.senderQuery} ka koi recent mail ya message nahi mila reply karne ke liye.`,
          steps,
        };
      }

      if (!targetItem.supportsInlineReply && targetItem.channel === 'gmail' && isLocked) {
        steps.push({
          stage: 'RemoteInput Availability',
          outcome: 'blocked',
          detail: 'Notification has no inline RemoteInput action; opening Gmail requires unlock.',
        });
        return {
          kind: 'RequiresUnlock',
          spokenResponse: `${targetItem.senderName} ke mail par direct reply available nahi hai. Phone unlock kijiye.`,
          steps,
        };
      }

      if (!ctx.isConfirmed) {
        steps.push({
          stage: 'Confirmation Gate',
          outcome: 'warn',
          detail: `Requesting spoken confirmation before RemoteInput reply to ${targetItem.senderName}.`,
        });
        return {
          kind: 'NeedsConfirmation',
          commandToConfirm: command,
          prompt: `${targetItem.senderName} ko ${targetItem.channel.toUpperCase()} par reply bhej doon: "${command.message}"? Yes ya Haan boliye.`,
          steps,
        };
      }

      const via: 'RemoteInput' | 'Gmail' | 'SmsManager' =
        targetItem.supportsInlineReply
          ? 'RemoteInput'
          : targetItem.channel === 'gmail'
            ? 'Gmail'
            : 'SmsManager';

      steps.push({
        stage: via === 'RemoteInput' ? 'RemoteInput.addResultsToIntent()' : `${via} Dispatch`,
        outcome: 'pass',
        detail: `Delivered inline reply to ${targetItem.senderName} (${targetItem.channel}) without opening app UI.`,
      });

      return {
        kind: 'MessageReplied',
        targetItem,
        replyText: command.message,
        via,
        spokenResponse:
          aiSpokenOverride || `${targetItem.senderName} ko reply bhej diya gaya hai.`,
        steps,
      };
    }

    case 'MorningBriefing': {
      steps.push({
        stage: 'Intent Router',
        outcome: 'pass',
        detail: 'MorningBriefing requested.',
      });

      if (!ctx.permissions.NOTIFICATION_LISTENER) {
        steps.push({
          stage: 'NotificationListenerService',
          outcome: 'blocked',
          detail: 'Cannot summarize unread mails/messages without Notification Access.',
        });
        return {
          kind: 'PermissionMissing',
          permission: 'NOTIFICATION_LISTENER',
          spokenResponse: 'Morning briefing ke liye Notification Access on kijiye.',
          steps,
        };
      }

      if (isLocked && !ctx.allowLockedNotifications) {
        steps.push({
          stage: 'Lock-Screen Privacy Policy',
          outcome: 'blocked',
          detail: 'Locked briefing blocked while allowLockedNotifications=false.',
        });
        return {
          kind: 'RequiresUnlock',
          spokenResponse:
            'Private briefing sunne ke liye phone unlock kijiye ya locked notifications allow kijiye.',
          steps,
        };
      }

      const unreadEmails = inbox.filter((i) => i.channel === 'gmail' && i.unread);
      const unreadMessages = inbox.filter(
        (i) => (i.channel === 'whatsapp' || i.channel === 'sms') && i.unread
      );
      const missedCalls = inbox.filter((i) => i.channel === 'missed_call' && i.unread);
      const nextAlarm = alarms.find((a) => a.enabled) ?? null;
      const pendingReminders = reminders.filter((r) => !r.completed);

      steps.push({
        stage: 'Briefing Aggregator',
        outcome: 'pass',
        detail: `Compiled ${unreadEmails.length} unread mails, ${unreadMessages.length} messages, ${missedCalls.length} missed calls, ${pendingReminders.length} reminders.`,
      });

      const emailNames = unreadEmails.map((e) => e.senderName).join(' aur ');
      const msgNames = unreadMessages.map((m) => m.senderName).join(' aur ');

      const defaultSummary =
        `Good morning! Aapke paas ${unreadEmails.length} unread emails hain` +
        (emailNames ? ` (${emailNames} se)` : '') +
        `, ${unreadMessages.length} unread messages` +
        (msgNames ? ` (${msgNames} se)` : '') +
        `, aur ${missedCalls.length} missed call hai. ` +
        (pendingReminders.length > 0
          ? `Agla reminder ${pendingReminders[0].timeLabel} par "${pendingReminders[0].title}" hai.`
          : 'Aaj koi pending reminder nahi hai.');

      return {
        kind: 'BriefingReady',
        briefing: {
          unreadEmails,
          unreadMessages,
          missedCalls,
          nextAlarm,
          pendingReminders,
        },
        spokenResponse: aiSpokenOverride || defaultSummary,
        steps,
      };
    }

    case 'SetAlarm': {
      steps.push({
        stage: 'AlarmClock.ACTION_SET_ALARM',
        outcome: 'pass',
        detail: `Scheduled alarm for ${command.time24} ("${command.label}") with EXTRA_SKIP_UI=true (works while locked).`,
      });
      const alarm = {
        id: `al-${Date.now()}`,
        time24: command.time24,
        label: command.label || 'Voice Alarm',
        enabled: true,
      };
      return {
        kind: 'AlarmScheduled',
        alarm,
        spokenResponse:
          aiSpokenOverride || `${command.time24} ka alarm "${alarm.label}" set kar diya hai.`,
        steps,
      };
    }

    case 'AddReminder': {
      steps.push({
        stage: 'Reminder Store',
        outcome: 'pass',
        detail: `Saved reminder "${command.title}" for ${command.timeLabel}.`,
      });
      const reminder = {
        id: `rem-${Date.now()}`,
        timeLabel: command.timeLabel || 'Today',
        title: command.title,
        completed: false,
      };
      return {
        kind: 'ReminderAdded',
        reminder,
        spokenResponse:
          aiSpokenOverride ||
          `${reminder.timeLabel} ke liye "${reminder.title}" ka reminder set kar diya hai.`,
        steps,
      };
    }

    case 'MediaControl': {
      const count = media.tracks.length;
      let nextPlaying = media.isPlaying;
      let nextTrackIndex = media.trackIndex;

      if (command.action === 'play') nextPlaying = true;
      else if (command.action === 'pause') nextPlaying = false;
      else if (command.action === 'toggle') nextPlaying = !media.isPlaying;
      else if (command.action === 'next') {
        nextTrackIndex = (media.trackIndex + 1) % count;
        nextPlaying = true;
      } else if (command.action === 'previous') {
        nextTrackIndex = (media.trackIndex - 1 + count) % count;
        nextPlaying = true;
      }

      const activeTrack = media.tracks[nextTrackIndex];
      steps.push({
        stage: 'AudioManager.dispatchMediaKeyEvent',
        outcome: 'pass',
        detail: `Action=${command.action} -> ${nextPlaying ? 'Playing' : 'Paused'} "${activeTrack.title}" (allowed while locked).`,
      });

      const defaultMsg =
        command.action === 'pause'
          ? 'Music pause kar diya hai.'
          : command.action === 'next'
            ? `Agla track play ho raha hai: ${activeTrack.title}.`
            : command.action === 'previous'
              ? `Pichla track play ho raha hai: ${activeTrack.title}.`
              : `${activeTrack.title} play ho raha hai.`;

      return {
        kind: 'MediaUpdated',
        action: command.action,
        nextPlaying,
        nextTrackIndex,
        activeTrack,
        spokenResponse: aiSpokenOverride || defaultMsg,
        steps,
      };
    }

    case 'ConversationalReply': {
      steps.push({
        stage: 'Jarvis Dialogue Engine',
        outcome: 'pass',
        detail: 'Spoken conversational response delivered via TextToSpeech (USAGE_ASSISTANT).',
      });
      return {
        kind: 'ConversationSpoken',
        spokenResponse: command.replyText,
        steps,
      };
    }

    case 'MakeCall': {
      steps.push({
        stage: 'CommandParser',
        outcome: 'pass',
        detail: `Intent=MakeCall, recipient="${command.recipientQuery}"`,
      });

      const rawDigits = command.recipientQuery.replace(/\D/g, '');
      if (EMERGENCY_NUMBERS.has(rawDigits)) {
        steps.push({
          stage: 'CALL_PRIVILEGED Guard',
          outcome: 'blocked',
          detail:
            'Emergency numbers cannot bypass the dialer without system-signature CALL_PRIVILEGED.',
        });
        return {
          kind: 'Error',
          spokenResponse:
            'Direct emergency calls require system-signature CALL_PRIVILEGED. Opening emergency dialer instead.',
          steps,
        };
      }

      if (isLocked && !ctx.allowLockedCalls) {
        steps.push({
          stage: 'LockScreenPolicy',
          outcome: 'blocked',
          detail: 'User preference allowLockedCalls=false while Keyguard is secure.',
        });
        return {
          kind: 'RequiresUnlock',
          spokenResponse: 'Calling while locked is disabled. Please unlock your phone.',
          steps,
        };
      }

      if (!ctx.permissions.CALL_PHONE) {
        steps.push({
          stage: 'CALL_PHONE Permission',
          outcome: 'blocked',
          detail: 'TelecomManager.placeCall() requires CALL_PHONE runtime permission.',
        });
        return {
          kind: 'PermissionMissing',
          permission: 'CALL_PHONE',
          spokenResponse: 'Grant Phone permission to place calls directly.',
          steps,
        };
      }

      const needsContacts = /[a-zA-Z\u0900-\u097F]/.test(command.recipientQuery);
      if (needsContacts && !ctx.permissions.READ_CONTACTS) {
        steps.push({
          stage: 'READ_CONTACTS Permission',
          outcome: 'blocked',
          detail: 'Cannot query ContactsContract without READ_CONTACTS.',
        });
        return {
          kind: 'PermissionMissing',
          permission: 'READ_CONTACTS',
          spokenResponse: `Grant Contacts permission so I can look up ${command.recipientQuery}.`,
          steps,
        };
      }

      const contact = resolveContact(command.recipientQuery, contacts);
      if (!contact) {
        steps.push({
          stage: 'ContactsRepository',
          outcome: 'warn',
          detail: `No contact matched "${command.recipientQuery}".`,
        });
        return {
          kind: 'Error',
          spokenResponse: `I could not find ${command.recipientQuery} in your contacts.`,
          steps,
        };
      }

      steps.push({
        stage: 'ContactsRepository',
        outcome: 'pass',
        detail: `Matched ${contact.displayName} (${contact.phoneNumber}).`,
      });

      if (isLocked && !ctx.isConfirmed) {
        steps.push({
          stage: 'Confirmation Gate',
          outcome: 'warn',
          detail: 'Device is locked; requesting spoken confirmation before TelecomManager.placeCall().',
        });
        return {
          kind: 'NeedsConfirmation',
          commandToConfirm: command,
          prompt: `Call ${contact.displayName}? Say yes to confirm.`,
          steps,
        };
      }

      const simNote = command.simLabel ? ` via ${command.simLabel} SIM` : '';
      steps.push({
        stage: 'TelecomManager.placeCall',
        outcome: 'pass',
        detail: isLocked
          ? `InCallUI launched above Keyguard via Telecom framework${simNote}.`
          : `Call initiated via TelecomManager${simNote} (EXTRA_PHONE_ACCOUNT_HANDLE).`,
      });

      return {
        kind: 'CallPlaced',
        contact,
        simLabel: command.simLabel,
        spokenResponse:
          aiSpokenOverride ||
          (command.simLabel
            ? `${command.simLabel} SIM se ${contact.displayName} ko call laga raha hoon.`
            : `Calling ${contact.displayName}.`),
        steps,
      };
    }

    case 'SendSms': {
      steps.push({
        stage: 'CommandParser',
        outcome: 'pass',
        detail: `Intent=SendSms, recipient="${command.recipientQuery}", length=${command.message.length} chars`,
      });

      if (isLocked && !ctx.allowLockedSms) {
        steps.push({
          stage: 'LockScreenPolicy',
          outcome: 'blocked',
          detail: 'allowLockedSms=false (safe default prevents unauthorized SMS while locked).',
        });
        return {
          kind: 'RequiresUnlock',
          spokenResponse: 'Unlock your phone first to send text messages, or enable Locked SMS in policy.',
          steps,
        };
      }

      if (!ctx.permissions.SEND_SMS) {
        steps.push({
          stage: 'SEND_SMS Permission',
          outcome: 'blocked',
          detail: 'SmsManager.sendTextMessage() denied: SEND_SMS not granted.',
        });
        return {
          kind: 'PermissionMissing',
          permission: 'SEND_SMS',
          spokenResponse: 'Please grant SMS permission to send text messages.',
          steps,
        };
      }

      const needsContacts = /[a-zA-Z\u0900-\u097F]/.test(command.recipientQuery);
      if (needsContacts && !ctx.permissions.READ_CONTACTS) {
        steps.push({
          stage: 'READ_CONTACTS Permission',
          outcome: 'blocked',
          detail: 'Cannot resolve contact name without READ_CONTACTS.',
        });
        return {
          kind: 'PermissionMissing',
          permission: 'READ_CONTACTS',
          spokenResponse: `Grant Contacts permission to look up ${command.recipientQuery}.`,
          steps,
        };
      }

      const contact = resolveContact(command.recipientQuery, contacts);
      if (!contact) {
        steps.push({
          stage: 'ContactsRepository',
          outcome: 'warn',
          detail: `No contact matched "${command.recipientQuery}".`,
        });
        return {
          kind: 'Error',
          spokenResponse: `I could not find ${command.recipientQuery} in your contacts.`,
          steps,
        };
      }

      steps.push({
        stage: 'ContactsRepository',
        outcome: 'pass',
        detail: `Matched ${contact.displayName} (${contact.phoneNumber}).`,
      });

      if (!ctx.isConfirmed) {
        steps.push({
          stage: 'Confirmation Gate',
          outcome: 'warn',
          detail: 'Requesting spoken confirmation before background SmsManager dispatch.',
        });
        return {
          kind: 'NeedsConfirmation',
          commandToConfirm: command,
          prompt: `Send SMS to ${contact.displayName}: "${command.message}". Say yes to send.`,
          steps,
        };
      }

      const parts = Math.max(1, Math.ceil(command.message.length / 160));
      steps.push({
        stage: 'SmsManager',
        outcome: 'pass',
        detail: `Dispatched ${parts > 1 ? `multipart (${parts} segments)` : 'single'} SMS with FLAG_IMMUTABLE PendingIntent.`,
      });

      return {
        kind: 'SmsSent',
        contact,
        message: command.message,
        parts,
        spokenResponse: aiSpokenOverride || `Message sent to ${contact.displayName}.`,
        steps,
      };
    }

    case 'SendWhatsApp': {
      steps.push({
        stage: 'CommandParser',
        outcome: 'pass',
        detail: `Intent=SendWhatsApp, recipient="${command.recipientQuery}"`,
      });

      if (isLocked) {
        steps.push({
          stage: 'LockScreenPolicy',
          outcome: 'blocked',
          detail: 'WhatsApp has no background send API and its UI is protected behind Keyguard.',
        });
        return {
          kind: 'RequiresUnlock',
          spokenResponse: 'WhatsApp message bhejne ke liye phone unlock kijiye.',
          steps,
        };
      }

      const needsContacts = /[a-zA-Z\u0900-\u097F]/.test(command.recipientQuery);
      if (needsContacts && !ctx.permissions.READ_CONTACTS) {
        steps.push({
          stage: 'READ_CONTACTS Permission',
          outcome: 'blocked',
          detail: 'Cannot resolve WhatsApp recipient without READ_CONTACTS.',
        });
        return {
          kind: 'PermissionMissing',
          permission: 'READ_CONTACTS',
          spokenResponse: `Grant Contacts permission to find ${command.recipientQuery} on WhatsApp.`,
          steps,
        };
      }

      const contact = resolveContact(command.recipientQuery, contacts);
      if (!contact) {
        steps.push({
          stage: 'ContactsRepository',
          outcome: 'warn',
          detail: `No contact matched "${command.recipientQuery}".`,
        });
        return {
          kind: 'Error',
          spokenResponse: `I could not find ${command.recipientQuery} in your contacts.`,
          steps,
        };
      }

      if (!contact.hasWhatsApp) {
        steps.push({
          stage: 'WhatsApp Profile Check',
          outcome: 'warn',
          detail: `${contact.displayName} has no registered WhatsApp profile on device.`,
        });
        return {
          kind: 'Error',
          spokenResponse: `${contact.displayName} WhatsApp par nahi hain. SMS try kijiye.`,
          steps,
        };
      }

      const deepLinkUri = `https://api.whatsapp.com/send?phone=${contact.e164Digits}&text=${encodeURIComponent(
        command.message
      )}`;
      const autoSendArmed = ctx.permissions.WHATSAPP_ACCESSIBILITY;

      steps.push({
        stage: 'Intent Deep-Link',
        outcome: 'pass',
        detail: `Prepared ACTION_VIEW -> com.whatsapp (${deepLinkUri.slice(0, 56)}...)`,
      });
      steps.push({
        stage: autoSendArmed ? 'WhatsAppAccessibilityService' : 'User Tap Confirmation',
        outcome: 'pass',
        detail: autoSendArmed
          ? 'One-shot send trigger armed (8s TTL) for hands-free button click.'
          : 'Play-compliant mode: chat opens pre-filled for one-tap manual send.',
      });

      return {
        kind: 'LaunchWhatsApp',
        contact,
        message: command.message,
        deepLinkUri,
        autoSendArmed,
        spokenResponse:
          aiSpokenOverride ||
          (autoSendArmed
            ? `Sending WhatsApp message to ${contact.displayName}.`
            : `Opening WhatsApp chat with ${contact.displayName}. Tap send when ready.`),
        steps,
      };
    }

    case 'OpenApp': {
      steps.push({
        stage: 'CommandParser',
        outcome: 'pass',
        detail: `Intent=OpenApp, query="${command.appNameQuery}"`,
      });

      const app = resolveInstalledApp(command.appNameQuery, apps);
      if (!app) {
        steps.push({
          stage: 'InstalledAppsRepository',
          outcome: 'warn',
          detail: `No launchable app matched "${command.appNameQuery}" via <queries> ACTION_MAIN.`,
        });
        return {
          kind: 'Error',
          spokenResponse: `I could not find an installed app named ${command.appNameQuery}.`,
          steps,
        };
      }

      steps.push({
        stage: 'InstalledAppsRepository',
        outcome: 'pass',
        detail: `Resolved ${app.label} (${app.packageName}).`,
      });

      const requiresUnlockFirst = isLocked && !app.showWhenLocked;
      steps.push({
        stage: 'startAssistantActivity()',
        outcome: requiresUnlockFirst ? 'warn' : 'pass',
        detail: requiresUnlockFirst
          ? `${app.label} does not declare showWhenLocked; Android will prompt for PIN/biometric unlock.`
          : `Launched ${app.label} cleanly via active VoiceInteractionSession BAL exemption.`,
      });

      return {
        kind: 'LaunchApp',
        app,
        requiresUnlockFirst,
        spokenResponse:
          aiSpokenOverride ||
          (requiresUnlockFirst
            ? `Unlock your phone to open ${app.label}.`
            : `Opening ${app.label}.`),
        steps,
      };
    }

    case 'ConfirmAction':
    case 'CancelAction':
      steps.push({
        stage: 'Session State',
        outcome: 'warn',
        detail: 'Received confirmation/cancel with no pending command.',
      });
      return {
        kind: 'Error',
        spokenResponse: 'There is no pending action to confirm or cancel.',
        steps,
      };

    case 'Unknown':
      steps.push({
        stage: 'CommandParser',
        outcome: 'warn',
        detail: `Unrecognized command: "${command.rawText}"`,
      });
      return {
        kind: 'Error',
        spokenResponse: `Samajh nahi aaya: "${command.rawText}". Call, SMS, WhatsApp, Mail padhne, Alarm ya Briefing bolkar try kijiye.`,
        steps,
      };
  }
}

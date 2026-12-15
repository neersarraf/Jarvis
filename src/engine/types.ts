export type DeviceLockMode = 'unlocked' | 'locked_secure' | 'direct_boot';

export type PermissionKey =
  | 'ROLE_ASSISTANT'
  | 'RECORD_AUDIO'
  | 'READ_CONTACTS'
  | 'CALL_PHONE'
  | 'SEND_SMS'
  | 'POST_NOTIFICATIONS'
  | 'NOTIFICATION_LISTENER'
  | 'WHATSAPP_ACCESSIBILITY';

export type PermissionMap = Record<PermissionKey, boolean>;

export interface ContactRecord {
  id: string;
  displayName: string;
  phoneNumber: string;
  e164Digits: string;
  email: string;
  hasWhatsApp: boolean;
  relation: string;
}

export interface InstalledAppRecord {
  packageName: string;
  label: string;
  category: string;
  accentHex: string;
  showWhenLocked: boolean;
}

export type InboxChannel = 'gmail' | 'whatsapp' | 'sms' | 'missed_call';

export interface InboxReply {
  id: string;
  text: string;
  timestamp: string;
  via: 'RemoteInput' | 'Gmail' | 'SmsManager';
}

export interface InboxItem {
  id: string;
  channel: InboxChannel;
  senderName: string;
  senderAddress: string;
  subject?: string;
  body: string;
  timestamp: string;
  unread: boolean;
  supportsInlineReply: boolean;
  replies: InboxReply[];
}

export interface AlarmItem {
  id: string;
  time24: string;
  label: string;
  enabled: boolean;
}

export interface ReminderItem {
  id: string;
  timeLabel: string;
  title: string;
  completed: boolean;
}

export interface MediaTrack {
  id: string;
  title: string;
  artist: string;
  appLabel: string;
}

export interface MediaPlayerState {
  isPlaying: boolean;
  trackIndex: number;
  tracks: MediaTrack[];
}

export type MediaActionType = 'play' | 'pause' | 'toggle' | 'next' | 'previous';

export type VoiceCommand =
  | { type: 'MakeCall'; recipientQuery: string; simLabel?: string }
  | { type: 'SendSms'; recipientQuery: string; message: string }
  | { type: 'SendWhatsApp'; recipientQuery: string; message: string }
  | { type: 'OpenApp'; appNameQuery: string }
  | {
      type: 'ReadInbox';
      channel: 'all' | 'gmail' | 'whatsapp' | 'sms' | 'missed_call';
      senderQuery?: string;
      unreadOnly?: boolean;
    }
  | {
      type: 'ReplyMessage';
      senderQuery: string;
      channel?: 'auto' | 'gmail' | 'whatsapp' | 'sms';
      message: string;
    }
  | { type: 'MorningBriefing' }
  | { type: 'SetAlarm'; time24: string; label: string }
  | { type: 'AddReminder'; timeLabel: string; title: string }
  | { type: 'MediaControl'; action: MediaActionType }
  | { type: 'ConversationalReply'; replyText: string }
  | { type: 'ConfirmAction' }
  | { type: 'CancelAction' }
  | { type: 'Unknown'; rawText: string };

export interface ExecutionContext {
  lockMode: DeviceLockMode;
  allowLockedCalls: boolean;
  allowLockedSms: boolean;
  allowLockedNotifications: boolean;
  isConfirmed: boolean;
  permissions: PermissionMap;
}

export interface DeviceSnapshot {
  contacts: ContactRecord[];
  apps: InstalledAppRecord[];
  inbox: InboxItem[];
  alarms: AlarmItem[];
  reminders: ReminderItem[];
  media: MediaPlayerState;
}

export interface PipelineStep {
  stage: string;
  outcome: 'pass' | 'warn' | 'blocked';
  detail: string;
}

export interface BriefingSummary {
  unreadEmails: InboxItem[];
  unreadMessages: InboxItem[];
  missedCalls: InboxItem[];
  nextAlarm: AlarmItem | null;
  pendingReminders: ReminderItem[];
}

export type ActionResult =
  | {
      kind: 'CallPlaced';
      contact: ContactRecord;
      simLabel?: string;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'SmsSent';
      contact: ContactRecord;
      message: string;
      parts: number;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'LaunchWhatsApp';
      contact: ContactRecord;
      message: string;
      deepLinkUri: string;
      autoSendArmed: boolean;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'LaunchApp';
      app: InstalledAppRecord;
      requiresUnlockFirst: boolean;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'InboxRead';
      items: InboxItem[];
      channelLabel: string;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'MessageReplied';
      targetItem: InboxItem;
      replyText: string;
      via: 'RemoteInput' | 'Gmail' | 'SmsManager';
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'BriefingReady';
      briefing: BriefingSummary;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'AlarmScheduled';
      alarm: AlarmItem;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'ReminderAdded';
      reminder: ReminderItem;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'MediaUpdated';
      action: MediaActionType;
      nextPlaying: boolean;
      nextTrackIndex: number;
      activeTrack: MediaTrack;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'ConversationSpoken';
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'NeedsConfirmation';
      commandToConfirm: VoiceCommand;
      prompt: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'RequiresUnlock';
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'PermissionMissing';
      permission: PermissionKey;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'SpeakerRejected';
      similarityScore: number;
      threshold: number;
      spokenResponse: string;
      steps: PipelineStep[];
    }
  | {
      kind: 'Error';
      spokenResponse: string;
      steps: PipelineStep[];
    };

export interface ExecutionLogEntry {
  id: string;
  timestamp: string;
  utterance: string;
  replyText: string;
  lockMode: DeviceLockMode;
  resultKind: ActionResult['kind'];
  source: 'gemini' | 'local';
  steps: PipelineStep[];
}

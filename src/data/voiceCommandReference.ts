import type { VoiceCommand } from '../engine/types';

export type CommandReferenceCategory =
  | 'all'
  | 'inbox'
  | 'calls'
  | 'messaging'
  | 'utilities'
  | 'apps';

export interface VoiceCommandReferenceItem {
  id: string;
  category: Exclude<CommandReferenceCategory, 'all'>;
  categoryLabel: string;
  actionTitle: string;
  expectedCommandType: VoiceCommand['type'];
  lockBehavior: string;
  hinglishExample: string;
  englishExample: string;
}

export const COMMAND_REFERENCE_CATEGORIES: ReadonlyArray<{
  id: CommandReferenceCategory;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'inbox', label: 'Inbox & Replies' },
  { id: 'calls', label: 'Briefing & Calls' },
  { id: 'messaging', label: 'Messaging' },
  { id: 'utilities', label: 'Alarms & Media' },
  { id: 'apps', label: 'Apps & Confirm' },
];

export const VOICE_COMMAND_REFERENCE: ReadonlyArray<VoiceCommandReferenceItem> = [
  {
    id: 'morning-briefing',
    category: 'calls',
    categoryLabel: 'Briefing & Calls',
    actionTitle: 'Morning Briefing',
    expectedCommandType: 'MorningBriefing',
    lockBehavior: 'Unlocked or policy-gated',
    hinglishExample: 'Jarvis, morning briefing sunao',
    englishExample: 'Give me my daily briefing',
  },
  {
    id: 'read-unread-mails',
    category: 'inbox',
    categoryLabel: 'Inbox & Replies',
    actionTitle: 'Read Unread Emails',
    expectedCommandType: 'ReadInbox',
    lockBehavior: 'Notification Access',
    hinglishExample: 'Mere unread mails padh ke batao',
    englishExample: 'Read my unread emails',
  },
  {
    id: 'read-whatsapp',
    category: 'inbox',
    categoryLabel: 'Inbox & Replies',
    actionTitle: 'Read WhatsApp Messages',
    expectedCommandType: 'ReadInbox',
    lockBehavior: 'Notification Access',
    hinglishExample: 'Priya ka WhatsApp message padho',
    englishExample: 'Check unread WhatsApp messages',
  },
  {
    id: 'read-sms-missed',
    category: 'inbox',
    categoryLabel: 'Inbox & Replies',
    actionTitle: 'Read SMS & Missed Calls',
    expectedCommandType: 'ReadInbox',
    lockBehavior: 'Notification Access',
    hinglishExample: 'Kiska SMS aaya hai batao',
    englishExample: 'Read my unread SMS messages',
  },
  {
    id: 'voice-reply',
    category: 'inbox',
    categoryLabel: 'Inbox & Replies',
    actionTitle: 'Voice Reply (RemoteInput)',
    expectedCommandType: 'ReplyMessage',
    lockBehavior: 'Spoken confirm required',
    hinglishExample: 'Priya ko reply karo ok 8 baje milte hain',
    englishExample: 'Reply to Priya saying I am on the way',
  },
  {
    id: 'make-call',
    category: 'calls',
    categoryLabel: 'Briefing & Calls',
    actionTitle: 'Place Phone Call',
    expectedCommandType: 'MakeCall',
    lockBehavior: 'Allowed locked w/ confirm',
    hinglishExample: 'Mom ko call lagao',
    englishExample: 'Call Mom',
  },
  {
    id: 'send-whatsapp',
    category: 'messaging',
    categoryLabel: 'Messaging',
    actionTitle: 'Send WhatsApp Message',
    expectedCommandType: 'SendWhatsApp',
    lockBehavior: 'Requires unlock',
    hinglishExample: 'WhatsApp Rahul pahunch gaya hoon',
    englishExample: 'Send WhatsApp to Rahul saying reaching in 10 mins',
  },
  {
    id: 'send-sms',
    category: 'messaging',
    categoryLabel: 'Messaging',
    actionTitle: 'Send SMS Text',
    expectedCommandType: 'SendSms',
    lockBehavior: 'Unlocked by default',
    hinglishExample: 'SMS Mom ghar pahunch gaya',
    englishExample: 'Send SMS to Mom saying reached safely',
  },
  {
    id: 'set-alarm',
    category: 'utilities',
    categoryLabel: 'Alarms & Media',
    actionTitle: 'Set Alarm',
    expectedCommandType: 'SetAlarm',
    lockBehavior: 'Works while locked',
    hinglishExample: 'Subah 6:30 baje ka alarm lagao',
    englishExample: 'Set an alarm for 7:00 AM',
  },
  {
    id: 'add-reminder',
    category: 'utilities',
    categoryLabel: 'Alarms & Media',
    actionTitle: 'Add Reminder',
    expectedCommandType: 'AddReminder',
    lockBehavior: 'Works while locked',
    hinglishExample: '8 baje electricity bill ka reminder set karo',
    englishExample: 'Remind me at 6 PM to call the client',
  },
  {
    id: 'media-play',
    category: 'utilities',
    categoryLabel: 'Alarms & Media',
    actionTitle: 'Play / Resume Music',
    expectedCommandType: 'MediaControl',
    lockBehavior: 'Works while locked',
    hinglishExample: 'Gaana bajao',
    englishExample: 'Play music',
  },
  {
    id: 'media-next-pause',
    category: 'utilities',
    categoryLabel: 'Alarms & Media',
    actionTitle: 'Skip or Pause Track',
    expectedCommandType: 'MediaControl',
    lockBehavior: 'Works while locked',
    hinglishExample: 'Agla gaana',
    englishExample: 'Pause music',
  },
  {
    id: 'open-app',
    category: 'apps',
    categoryLabel: 'Apps & Confirm',
    actionTitle: 'Open Installed App',
    expectedCommandType: 'OpenApp',
    lockBehavior: 'Unlock challenge if secure',
    hinglishExample: 'YouTube kholo',
    englishExample: 'Open Spotify app',
  },
  {
    id: 'confirm-action',
    category: 'apps',
    categoryLabel: 'Apps & Confirm',
    actionTitle: 'Confirm Pending Action',
    expectedCommandType: 'ConfirmAction',
    lockBehavior: 'Spoken approval',
    hinglishExample: 'Bhej do',
    englishExample: 'Confirm',
  },
  {
    id: 'cancel-action',
    category: 'apps',
    categoryLabel: 'Apps & Confirm',
    actionTitle: 'Cancel Pending Action',
    expectedCommandType: 'CancelAction',
    lockBehavior: 'Immediate abort',
    hinglishExample: 'Mat bhejo',
    englishExample: 'Cancel',
  },
];

export function filterVoiceCommandReference(
  items: ReadonlyArray<VoiceCommandReferenceItem>,
  category: CommandReferenceCategory,
  query: string
): VoiceCommandReferenceItem[] {
  const normalizedQuery = query.trim().toLowerCase();
  return items.filter((item) => {
    if (category !== 'all' && item.category !== category) {
      return false;
    }
    if (!normalizedQuery) return true;
    return (
      item.actionTitle.toLowerCase().includes(normalizedQuery) ||
      item.categoryLabel.toLowerCase().includes(normalizedQuery) ||
      item.hinglishExample.toLowerCase().includes(normalizedQuery) ||
      item.englishExample.toLowerCase().includes(normalizedQuery) ||
      item.lockBehavior.toLowerCase().includes(normalizedQuery)
    );
  });
}

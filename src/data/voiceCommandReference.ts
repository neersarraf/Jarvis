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
    id: 'wake-hey-jarvis',
    category: 'calls',
    categoryLabel: 'Briefing & Calls',
    actionTitle: 'Wake Word ("Yes Boss" + Listen)',
    expectedCommandType: 'ConversationalReply',
    lockBehavior: 'Online & Offline instant wake',
    hinglishExample: 'Hey Jarvis',
    englishExample: 'Ok Jarvis',
  },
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
    id: 'pending-notif-check',
    category: 'inbox',
    categoryLabel: 'Inbox & Replies',
    actionTitle: 'Pending Notification Check (Yes/No)',
    expectedCommandType: 'ReadInbox',
    lockBehavior: 'Privacy-safe count only',
    hinglishExample: 'Koi pending notification hai?',
    englishExample: 'Any pending notifications?',
  },
  {
    id: 'pending-notif-source',
    category: 'inbox',
    categoryLabel: 'Inbox & Replies',
    actionTitle: 'Notification Source Names Only',
    expectedCommandType: 'ReadInbox',
    lockBehavior: 'App names only (hides text)',
    hinglishExample: 'Kiska notification hai?',
    englishExample: 'Which app notification is pending?',
  },
  {
    id: 'make-call',
    category: 'calls',
    categoryLabel: 'Briefing & Calls',
    actionTitle: 'Dual-SIM Call (Personal / Office)',
    expectedCommandType: 'MakeCall',
    lockBehavior: 'Asks Personal or Office SIM',
    hinglishExample: 'Ram ko call lagao',
    englishExample: 'Call Ram',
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
    actionTitle: 'Mood Music (Online YouTube & Offline)',
    expectedCommandType: 'MediaControl',
    lockBehavior: 'Asks Hindi mood + source',
    hinglishExample: 'Gaana bajao',
    englishExample: 'Play the music',
  },
  {
    id: 'youtube-direct-song',
    category: 'utilities',
    categoryLabel: 'Alarms & Media',
    actionTitle: 'Play Song on YouTube Online',
    expectedCommandType: 'MediaControl',
    lockBehavior: 'YouTube stream / Offline fallback',
    hinglishExample: 'YouTube par Kesariya bajao',
    englishExample: 'Play Kesariya on YouTube',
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
    id: 'open-camera',
    category: 'apps',
    categoryLabel: 'Apps & Confirm',
    actionTitle: 'Open Camera Directly',
    expectedCommandType: 'OpenApp',
    lockBehavior: 'Direct camera launch',
    hinglishExample: 'Camera open karo',
    englishExample: 'Open camera',
  },
  {
    id: 'video-record',
    category: 'apps',
    categoryLabel: 'Apps & Confirm',
    actionTitle: 'Start Video Recording',
    expectedCommandType: 'OpenApp',
    lockBehavior: 'Direct VIDEO_CAMERA intent',
    hinglishExample: 'Video record karo',
    englishExample: 'Record a video',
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
    id: 'torch-toggle',
    category: 'utilities',
    categoryLabel: 'Device & Routines',
    actionTitle: 'Flashlight / Torch Control',
    expectedCommandType: 'ConversationalReply',
    lockBehavior: 'Works 100% offline',
    hinglishExample: 'Torch on karo',
    englishExample: 'Turn off flashlight',
  },
  {
    id: 'dnd-brightness',
    category: 'utilities',
    categoryLabel: 'Device & Routines',
    actionTitle: 'Do Not Disturb & Brightness',
    expectedCommandType: 'ConversationalReply',
    lockBehavior: 'Instant hardware toggle',
    hinglishExample: 'Brightness 40% karo',
    englishExample: 'Turn on Do Not Disturb',
  },
  {
    id: 'smart-routine-night',
    category: 'utilities',
    categoryLabel: 'Device & Routines',
    actionTitle: 'Multi-Step Smart Routine (Good Night)',
    expectedCommandType: 'ConversationalReply',
    lockBehavior: 'DND + Dim + Pause + 6:30 Alarm',
    hinglishExample: 'Good night Jarvis',
    englishExample: 'Run Office Focus Mode',
  },
  {
    id: 'countdown-timer',
    category: 'utilities',
    categoryLabel: 'Notes & Timers',
    actionTitle: 'Live Countdown Timer',
    expectedCommandType: 'ConversationalReply',
    lockBehavior: 'Works 100% offline',
    hinglishExample: '10 minute ka timer lagao',
    englishExample: 'Set a 5 minute timer for tea',
  },
  {
    id: 'shopping-list-notes',
    category: 'utilities',
    categoryLabel: 'Notes & Timers',
    actionTitle: 'Shopping List & Voice Notes',
    expectedCommandType: 'ConversationalReply',
    lockBehavior: 'Saved locally & read aloud',
    hinglishExample: 'Shopping list me doodh add karo',
    englishExample: 'Read my shopping list',
  },
  {
    id: 'calendar-event',
    category: 'utilities',
    categoryLabel: 'Notes & Timers',
    actionTitle: 'Schedule Calendar Event',
    expectedCommandType: 'ConversationalReply',
    lockBehavior: 'Calendar intent & sync',
    hinglishExample: 'Kal 3 baje dentist meeting add karo',
    englishExample: 'Show my calendar schedule today',
  },
  {
    id: 'maps-navigation',
    category: 'apps',
    categoryLabel: 'Maps & Live Search',
    actionTitle: 'Google Maps Turn-by-Turn Navigation',
    expectedCommandType: 'OpenApp',
    lockBehavior: 'Direct Maps navigation deep-link',
    hinglishExample: 'Airport ka rasta dikhao',
    englishExample: 'Navigate to India Gate',
  },
  {
    id: 'live-weather-search',
    category: 'calls',
    categoryLabel: 'Maps & Live Search',
    actionTitle: 'Live Weather & Google Search Q&A',
    expectedCommandType: 'ConversationalReply',
    lockBehavior: 'Gemini + Google Search Grounding',
    hinglishExample: 'Aaj Delhi ka mausam kaisa hai?',
    englishExample: 'What is the latest gold rate in India today?',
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

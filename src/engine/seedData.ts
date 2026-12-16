import type {
  AlarmItem,
  ContactRecord,
  InboxItem,
  InstalledAppRecord,
  MediaPlayerState,
  PermissionMap,
  ReminderItem,
} from './types';

export const DEFAULT_PERMISSIONS: PermissionMap = {
  ROLE_ASSISTANT: true,
  RECORD_AUDIO: true,
  READ_CONTACTS: true,
  CALL_PHONE: true,
  SEND_SMS: true,
  POST_NOTIFICATIONS: true,
  NOTIFICATION_LISTENER: true,
  WHATSAPP_ACCESSIBILITY: false,
};

export const SEED_CONTACTS: ContactRecord[] = [
  {
    id: 'c-mom',
    displayName: 'Mom',
    phoneNumber: '+91 98201 44120',
    e164Digits: '919820144120',
    email: 'mom.family@gmail.com',
    hasWhatsApp: true,
    relation: 'Family',
  },
  {
    id: 'c-ram',
    displayName: 'Ram Sharma',
    phoneNumber: '+91 98765 43210',
    e164Digits: '919876543210',
    email: 'ram.sharma@gmail.com',
    hasWhatsApp: true,
    relation: 'Friend / Office',
  },
  {
    id: 'c-alex',
    displayName: 'Alex Rivera',
    phoneNumber: '+1 (415) 555-0198',
    e164Digits: '14155550198',
    email: 'alex.rivera@acme.dev',
    hasWhatsApp: true,
    relation: 'Engineering Lead',
  },
  {
    id: 'c-priya',
    displayName: 'Priya Nair',
    phoneNumber: '+91 98112 77045',
    e164Digits: '919811277045',
    email: 'priya.nair@studio.in',
    hasWhatsApp: true,
    relation: 'Product Design',
  },
  {
    id: 'c-david',
    displayName: 'David Chen',
    phoneNumber: '+1 (212) 555-0129',
    e164Digits: '12125550129',
    email: 'david.chen@ops.io',
    hasWhatsApp: false,
    relation: 'Operations',
  },
  {
    id: 'c-office',
    displayName: 'Dr. Elena Brooks',
    phoneNumber: '+1 (415) 555-0177',
    e164Digits: '14155550177',
    email: 'clinic@brookscare.org',
    hasWhatsApp: false,
    relation: 'Clinic',
  },
];

export const SEED_INBOX: InboxItem[] = [
  {
    id: 'msg-gmail-1',
    channel: 'gmail',
    senderName: 'Alex Rivera',
    senderAddress: 'alex.rivera@acme.dev',
    subject: 'Sprint Review moved to 4:00 PM',
    body: 'Hey, can we shift today’s Android release sync from 3 PM to 4 PM? Let me know if that works.',
    timestamp: '09:28',
    unread: true,
    supportsInlineReply: true,
    replies: [],
  },
  {
    id: 'msg-wa-1',
    channel: 'whatsapp',
    senderName: 'Priya Nair',
    senderAddress: '+91 98112 77045',
    body: 'Are we still on for dinner at 8 tonight? I can book the table near Indiranagar.',
    timestamp: '09:34',
    unread: true,
    supportsInlineReply: true,
    replies: [],
  },
  {
    id: 'msg-sms-1',
    channel: 'sms',
    senderName: 'Mom',
    senderAddress: '+91 98201 44120',
    body: 'Beta, sham ko ghar aate waqt fresh fruits le aana.',
    timestamp: '09:15',
    unread: true,
    supportsInlineReply: true,
    replies: [],
  },
  {
    id: 'msg-gmail-2',
    channel: 'gmail',
    senderName: 'Dr. Elena Brooks',
    senderAddress: 'clinic@brookscare.org',
    subject: 'Lab Report Ready for Pickup',
    body: 'Your routine blood panel is ready and all markers look normal. No follow-up needed.',
    timestamp: '08:40',
    unread: true,
    supportsInlineReply: false,
    replies: [],
  },
  {
    id: 'msg-call-1',
    channel: 'missed_call',
    senderName: 'David Chen',
    senderAddress: '+1 (212) 555-0129',
    body: 'Missed voice call (2 rings)',
    timestamp: '09:05',
    unread: true,
    supportsInlineReply: false,
    replies: [],
  },
];

export const SEED_ALARMS: AlarmItem[] = [
  { id: 'al-1', time24: '07:00', label: 'Morning Workout', enabled: true },
  { id: 'al-2', time24: '08:30', label: 'Daily Standup Prep', enabled: false },
];

export const SEED_REMINDERS: ReminderItem[] = [
  { id: 'rem-1', timeLabel: '14:00', title: 'Send APK build to QA team', completed: false },
  { id: 'rem-2', timeLabel: '18:30', title: 'Pick up pharmacy refill', completed: false },
];

export const SEED_MEDIA: MediaPlayerState = {
  isPlaying: false,
  trackIndex: 0,
  tracks: [
    { id: 'tr-1', title: 'Midnight Focus', artist: 'A.R. Instrumental', appLabel: 'Spotify' },
    { id: 'tr-2', title: 'Monsoon Lo-Fi', artist: 'Bangalore Beats', appLabel: 'Spotify' },
    { id: 'tr-3', title: 'Acoustic Horizon', artist: 'Prateek Sessions', appLabel: 'Spotify' },
  ],
};

export const SEED_APPS: InstalledAppRecord[] = [
  {
    packageName: 'com.spotify.music',
    label: 'Spotify',
    category: 'Media',
    accentHex: '#15803D',
    showWhenLocked: false,
  },
  {
    packageName: 'com.google.android.apps.maps',
    label: 'Google Maps',
    category: 'Navigation',
    accentHex: '#1D4ED8',
    showWhenLocked: false,
  },
  {
    packageName: 'com.google.android.youtube',
    label: 'YouTube',
    category: 'Video',
    accentHex: '#DC2626',
    showWhenLocked: false,
  },
  {
    packageName: 'com.whatsapp',
    label: 'WhatsApp',
    category: 'Messaging',
    accentHex: '#047857',
    showWhenLocked: false,
  },
  {
    packageName: 'com.android.camera2',
    label: 'Camera',
    category: 'Photography',
    accentHex: '#334155',
    showWhenLocked: true,
  },
  {
    packageName: 'com.google.android.gm',
    label: 'Gmail',
    category: 'Communication',
    accentHex: '#B91C1C',
    showWhenLocked: false,
  },
  {
    packageName: 'com.android.settings',
    label: 'Settings',
    category: 'System',
    accentHex: '#475569',
    showWhenLocked: false,
  },
  {
    packageName: 'com.android.deskclock',
    label: 'Clock',
    category: 'Utility',
    accentHex: '#0F766E',
    showWhenLocked: true,
  },
];

export const QUICK_COMMANDS = [
  { label: 'Hey Jarvis', utterance: 'Hey Jarvis' },
  { label: 'Call Ram', utterance: 'Call Ram' },
  { label: 'Video Record', utterance: 'Video record karo' },
  { label: 'Selfie Lo', utterance: 'Selfie lo' },
  { label: 'Play Music', utterance: 'Play the music' },
  { label: 'Read Notifs', utterance: 'Notifications padh ke batao' },
  { label: 'Torch + Full Bright', utterance: 'Torch on karo aur brightness full karo' },
  { label: 'Phone Health', utterance: 'Phone health batao' },
  { label: 'Voice Math', utterance: '1500 ka 18 percent kitna hota hai' },
  { label: 'Amazon Search', utterance: 'Amazon par power bank dhundo' },
  { label: 'Nearby Pump', utterance: 'Paas me petrol pump dikhao' },
  { label: 'Good Night', utterance: 'Good night Jarvis' },
  { label: '5m Timer', utterance: '5 minute ka timer lagao' },
  { label: 'Joke Sunao', utterance: 'Ek joke sunao' },
];

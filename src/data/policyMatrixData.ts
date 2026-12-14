import type { DeviceLockMode, PermissionKey } from '../engine/types';

export type CapabilityStatus = 'allowed_locked' | 'blocked_locked' | 'system_only';

export interface LockMatrixEntry {
  id: string;
  operation: string;
  status: CapabilityStatus;
  permissionClass: 'User-Authorized' | 'System-Signature Only' | 'OS Security Boundary';
  requiredGrants: string;
  mechanism: string;
  reason: string;
  testPreset?: {
    utterance: string;
    lockMode: DeviceLockMode;
  };
}

export interface PermissionGuideItem {
  id: string;
  key?: PermissionKey;
  name: string;
  category: 'Special Role & Settings' | 'Runtime Permission' | 'System-Signature Only';
  timing: string;
  purpose: string;
  fallback: string;
  userGrantable: boolean;
}

export const LOCK_MATRIX_ENTRIES: LockMatrixEntry[] = [
  {
    id: 'voice-overlay',
    operation: 'Launch Jarvis Overlay, Listen & Speak Back (Hinglish / English)',
    status: 'allowed_locked',
    permissionClass: 'User-Authorized',
    requiredGrants: 'ROLE_ASSISTANT · RECORD_AUDIO',
    mechanism: 'VoiceInteractionSession + TextToSpeech',
    reason:
      'supportsLaunchVoiceAssistFromKeyguard="true" renders the assistant overlay above Keyguard with mic capture and spoken TTS.',
    testPreset: { utterance: 'Call Mom', lockMode: 'locked_secure' },
  },
  {
    id: 'alarms-media',
    operation: 'Set Alarms, Reminders & Control Media Playback',
    status: 'allowed_locked',
    permissionClass: 'User-Authorized',
    requiredGrants: 'SET_ALARM · AudioManager',
    mechanism: 'AlarmClock.ACTION_SET_ALARM (EXTRA_SKIP_UI) · dispatchMediaKeyEvent',
    reason:
      'Setting alarms with EXTRA_SKIP_UI and controlling music play/pause/next do not expose private screens and work seamlessly while locked.',
    testPreset: { utterance: 'Subah 6:30 ka alarm laga do', lockMode: 'locked_secure' },
  },
  {
    id: 'place-call',
    operation: 'Place Standard Phone Call',
    status: 'allowed_locked',
    permissionClass: 'User-Authorized',
    requiredGrants: 'CALL_PHONE · READ_CONTACTS',
    mechanism: 'TelecomManager.placeCall()',
    reason:
      'Android Telecom InCallUI natively renders over Keyguard. Pair with a user lock-screen toggle and spoken confirmation.',
    testPreset: { utterance: 'Call Mom', lockMode: 'locked_secure' },
  },
  {
    id: 'notification-read-reply',
    operation: 'Read Unread Emails/Messages & Inline RemoteInput Reply',
    status: 'allowed_locked',
    permissionClass: 'User-Authorized',
    requiredGrants: 'BIND_NOTIFICATION_LISTENER_SERVICE (Opt-In Privacy Toggle)',
    mechanism: 'NotificationListenerService + RemoteInput.addResultsToIntent()',
    reason:
      'Technically possible while locked via active StatusBarNotifications, but blocked by default in our privacy policy until the user unlocks or enables Locked Notifications.',
    testPreset: {
      utterance: 'Mere unread mails padh ke batao kiska mail hai',
      lockMode: 'unlocked',
    },
  },
  {
    id: 'send-sms',
    operation: 'Send Background SMS',
    status: 'allowed_locked',
    permissionClass: 'User-Authorized',
    requiredGrants: 'SEND_SMS · READ_CONTACTS',
    mechanism: 'SmsManager.sendTextMessage()',
    reason:
      'Executes without launching an Activity. Disabled by default while locked to prevent unauthorized texts by bystanders.',
    testPreset: {
      utterance: 'Send SMS to Alex saying I am 5 minutes away',
      lockMode: 'locked_secure',
    },
  },
  {
    id: 'whatsapp-msg',
    operation: 'Open New WhatsApp Chat (Without Active Notification)',
    status: 'blocked_locked',
    permissionClass: 'OS Security Boundary',
    requiredGrants: 'Unlock Required + READ_CONTACTS',
    mechanism: 'api.whatsapp.com/send deep-link',
    reason:
      'Starting a brand-new WhatsApp message requires opening WhatsApp UI, which is blocked behind Keyguard. (Replying to an existing WhatsApp notification CAN work via RemoteInput.)',
    testPreset: {
      utterance: 'Send WhatsApp to Priya saying Dinner at 8 works',
      lockMode: 'locked_secure',
    },
  },
  {
    id: 'open-3p-app',
    operation: 'Open Standard Third-Party Apps (Spotify, Gmail, Maps)',
    status: 'blocked_locked',
    permissionClass: 'OS Security Boundary',
    requiredGrants: 'Unlock Required + <queries>',
    mechanism: 'startAssistantActivity() -> Keyguard Prompt',
    reason:
      'Standard activities do not set showWhenLocked; Android automatically shows the PIN/biometric prompt before revealing the app.',
    testPreset: { utterance: 'Open Spotify', lockMode: 'locked_secure' },
  },
  {
    id: 'direct-boot',
    operation: 'Contact & Notification Access Before First Unlock (Direct Boot)',
    status: 'blocked_locked',
    permissionClass: 'OS Security Boundary',
    requiredGrants: 'UserManager.isUserUnlocked == true',
    mechanism: 'Android File-Based Encryption (CE Storage)',
    reason:
      'Immediately after reboot, ContactsContract and notification payloads remain encrypted until the user unlocks once.',
    testPreset: { utterance: 'Jarvis, morning briefing sunao', lockMode: 'direct_boot' },
  },
  {
    id: 'dsp-hotword',
    operation: 'Screen-Off Always-On DSP Wake Word ("Hey Jarvis")',
    status: 'system_only',
    permissionClass: 'System-Signature Only',
    requiredGrants: 'CAPTURE_AUDIO_HOTWORD · MANAGE_HOTWORD_DETECTION',
    mechanism: 'AlwaysOnHotwordDetector / HotwordDetectionService',
    reason:
      'Protected by signature|privileged permissions. Normal apps use system assist gestures (long-press Power/Home or Bluetooth headset button).',
  },
  {
    id: 'emergency-call',
    operation: 'Bypass Dialer for Emergency Calls (911 / 112)',
    status: 'system_only',
    permissionClass: 'System-Signature Only',
    requiredGrants: 'CALL_PRIVILEGED',
    mechanism: 'Privileged Telecom Routing',
    reason:
      'Android intercepts emergency numbers from CALL_PHONE and redirects to the emergency dialer unless the caller holds system CALL_PRIVILEGED.',
    testPreset: { utterance: 'Call 911', lockMode: 'unlocked' },
  },
  {
    id: 'system-toggles',
    operation: 'Voice Unlock / Toggle Airplane Mode & Mobile Data',
    status: 'system_only',
    permissionClass: 'System-Signature Only',
    requiredGrants: 'MODIFY_PHONE_STATE · WRITE_SECURE_SETTINGS',
    mechanism: 'Platform TrustAgent & Telephony Internals',
    reason:
      'Restricted to platform-signed OEM apps to prevent unauthorized radio manipulation or voice spoofing.',
  },
];

export const PERMISSION_GUIDE_ITEMS: PermissionGuideItem[] = [
  {
    id: 'role-assistant',
    key: 'ROLE_ASSISTANT',
    name: 'Default Digital Assistant (ROLE_ASSISTANT)',
    category: 'Special Role & Settings',
    timing: 'Initial Onboarding (SetupActivity)',
    purpose: 'Required so system_server binds AssistantVoiceInteractionService and routes keyguard/hardware triggers.',
    fallback: 'App cannot act as a system overlay; usable only when manually opened.',
    userGrantable: true,
  },
  {
    id: 'notification-listener',
    key: 'NOTIFICATION_LISTENER',
    name: 'Notification Access (BIND_NOTIFICATION_LISTENER_SERVICE)',
    category: 'Special Role & Settings',
    timing: 'Onboarding or when user enables Mail/Message Readout & Replies',
    purpose:
      'Lets Jarvis read incoming Gmail, WhatsApp, and SMS notifications by sender and send inline replies via RemoteInput without Accessibility scraping.',
    fallback: 'Morning briefing and mail/message readouts are unavailable.',
    userGrantable: true,
  },
  {
    id: 'record-audio',
    key: 'RECORD_AUDIO',
    name: 'android.permission.RECORD_AUDIO',
    category: 'Runtime Permission',
    timing: 'Onboarding (before first voice invocation)',
    purpose: 'Allows SpeechRecognizer inside AssistantSession to capture microphone audio.',
    fallback: 'Voice capture disabled; prompt user to open SetupActivity.',
    userGrantable: true,
  },
  {
    id: 'read-contacts',
    key: 'READ_CONTACTS',
    name: 'android.permission.READ_CONTACTS',
    category: 'Runtime Permission',
    timing: 'Just-in-Time on first spoken contact name',
    purpose: 'Resolves spoken names like "Mom" or "Priya" to phone numbers and E.164 WhatsApp numbers.',
    fallback: 'Users can still dial or text raw spoken phone digits.',
    userGrantable: true,
  },
  {
    id: 'call-phone',
    key: 'CALL_PHONE',
    name: 'android.permission.CALL_PHONE',
    category: 'Runtime Permission',
    timing: 'Just-in-Time on first Call command',
    purpose: 'Places calls directly via TelecomManager.placeCall() including over the lock screen.',
    fallback: 'Fallback to Intent.ACTION_DIAL (opens pre-filled dialer requiring unlock and tap).',
    userGrantable: true,
  },
  {
    id: 'send-sms',
    key: 'SEND_SMS',
    name: 'android.permission.SEND_SMS',
    category: 'Runtime Permission',
    timing: 'Just-in-Time on first SMS command (Play Store Default Assistant justification required)',
    purpose: 'Dispatches single or multipart SMS messages silently via SmsManager.',
    fallback: 'Fallback to ACTION_SENDTO smsto: URI (opens messaging app pre-filled).',
    userGrantable: true,
  },
  {
    id: 'post-notifications',
    key: 'POST_NOTIFICATIONS',
    name: 'android.permission.POST_NOTIFICATIONS (API 33+)',
    category: 'Runtime Permission',
    timing: 'Onboarding or prior to SMS delivery status / FGS alerts',
    purpose: 'Displays SMS delivery feedback and optional foreground listener notification.',
    fallback: 'Assistant relies strictly on spoken TTS feedback.',
    userGrantable: true,
  },
  {
    id: 'whatsapp-a11y',
    key: 'WHATSAPP_ACCESSIBILITY',
    name: 'AccessibilityService (WhatsApp Auto-Send Opt-In)',
    category: 'Special Role & Settings',
    timing: 'Opt-in only from Settings (Play Store Accessibility policy applies)',
    purpose: 'Optional fallback only for brand-new WhatsApp chats where no active notification RemoteInput exists.',
    fallback: 'Recommended default: RemoteInput for replies, Intent deep-link for new chats.',
    userGrantable: true,
  },
  {
    id: 'capture-hotword',
    name: 'CAPTURE_AUDIO_HOTWORD & MANAGE_HOTWORD_DETECTION',
    category: 'System-Signature Only',
    timing: 'Not requestable (platform signature required)',
    purpose: 'Hardware DSP always-on screen-off wake-word detection ("Hey Jarvis").',
    fallback: 'Use Android system assist gestures (long-press Power/Home, corner swipe, Bluetooth button).',
    userGrantable: false,
  },
  {
    id: 'call-privileged',
    name: 'CALL_PRIVILEGED & MODIFY_PHONE_STATE',
    category: 'System-Signature Only',
    timing: 'Not requestable (platform signature required)',
    purpose: 'Direct emergency call routing and airplane/cellular radio toggles.',
    fallback: 'Route emergency calls to system emergency dialer; open Settings panel for network toggles.',
    userGrantable: false,
  },
];

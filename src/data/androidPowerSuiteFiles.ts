import deviceHardwareKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/hardware/DeviceHardwareController.kt?raw';
import personalProductivityKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/engine/PersonalProductivityStore.kt?raw';
import jarvisCommandEngineKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/engine/JarvisCommandEngine.kt?raw';
import cloudBridgeKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/JarvisCloudBridge.kt?raw';
import wakeForegroundKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/JarvisWakeForegroundService.kt?raw';
import offlineWakeSpotterKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/OfflineWakeSpotter.kt?raw';
import quickTileKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/JarvisQuickTileService.kt?raw';
import bootReceiverKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/JarvisBootReceiver.kt?raw';
import speakerVoiceVerifierKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/SpeakerVoiceVerifier.kt?raw';
import jarvisVisKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/AssistantVoiceInteractionService.kt?raw';
import jarvisNotifListenerKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/notifications/AssistantNotificationListenerService.kt?raw';
import setupActivityKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/ui/SetupActivity.kt?raw';
import floatingOverlayKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/ui/JarvisFloatingOverlayController.kt?raw';
import videoRecorderActivityKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/ui/JarvisVideoRecorderActivity.kt?raw';
import localMusicPlayerKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/media/LocalMusicPlayer.kt?raw';
import personalAssistantVaultKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/engine/PersonalAssistantVault.kt?raw';
import reminderReceiverKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/JarvisReminderReceiver.kt?raw';
import type { AndroidSourceFile } from './androidConfigFiles';

export const ANDROID_POWER_SUITE_FILES: AndroidSourceFile[] = [
  {
    id: 'jarvis-offline-wake-spotter',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/OfflineWakeSpotter.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Silent 16kHz PCM AudioRecord ring-buffer wake spotter with adaptive noise-floor VAD, active phone-call mic guard, and single-pass "Hey Jarvis" + Owner Voiceprint match.',
    privilegeNote: 'User-Authorized',
    content: offlineWakeSpotterKt,
  },
  {
    id: 'jarvis-wake-foreground-service',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/JarvisWakeForegroundService.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Self-contained Android 14+ background assistant with PARTIAL_WAKE_LOCK, OfflineWakeSpotter, floating overlay, and automatic hands-free command execution.',
    privilegeNote: 'User-Authorized',
    content: wakeForegroundKt,
  },
  {
    id: 'jarvis-floating-overlay',
    path: 'app/src/main/java/com/voiceassist/jarvis/ui/JarvisFloatingOverlayController.kt',
    group: 'Accessibility & UI',
    language: 'kotlin',
    summary:
      'SYSTEM_ALERT_WINDOW floating Jarvis listening bar rendered cleanly on top of any open app with live 5-bar waveform, "Yes Boss, bataiye" status, and tap-to-dismiss.',
    privilegeNote: 'User-Authorized',
    content: floatingOverlayKt,
  },
  {
    id: 'jarvis-video-recorder-activity',
    path: 'app/src/main/java/com/voiceassist/jarvis/ui/JarvisVideoRecorderActivity.kt',
    group: 'Accessibility & UI',
    language: 'kotlin',
    summary:
      'Native Camera2 + MediaRecorder auto-start hands-free video recorder (front/back lens) that saves MP4 directly to Gallery (Movies/Jarvis) and stops via "Video stop karo".',
    privilegeNote: 'User-Authorized',
    content: videoRecorderActivityKt,
  },
  {
    id: 'jarvis-local-music-player',
    path: 'app/src/main/java/com/voiceassist/jarvis/media/LocalMusicPlayer.kt',
    group: 'Notifications & Utilities',
    language: 'kotlin',
    summary:
      'Built-in MediaStore.Audio offline MP3/M4A scanner & MediaPlayer with Hindi mood matching and next/previous/pause/resume transport controls.',
    privilegeNote: 'User-Authorized',
    content: localMusicPlayerKt,
  },
  {
    id: 'jarvis-boot-receiver',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/JarvisBootReceiver.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Auto-restarts JarvisWakeForegroundService on device reboot (BOOT_COMPLETED) when background Hey Jarvis wake mode and mic permission are enabled.',
    privilegeNote: 'User-Authorized',
    content: bootReceiverKt,
  },
  {
    id: 'jarvis-speaker-verifier-v2',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/SpeakerVoiceVerifier.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Dual timbre + syllable-cadence voiceprint verifier (Goertzel 10 vocal-tract bands + pitch + 24-bin wake envelope) for instant single-pass "Hey Jarvis" speaker match.',
    privilegeNote: 'User-Authorized',
    content: speakerVoiceVerifierKt,
  },
  {
    id: 'jarvis-vis-live',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/AssistantVoiceInteractionService.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Real system default assistant VoiceInteractionService & AssistantSession that pauses background service, says "Yes Boss, bataiye", opens system SpeechRecognizer, and runs JarvisCommandEngine.',
    privilegeNote: 'User-Authorized',
    content: jarvisVisKt,
  },
  {
    id: 'jarvis-command-engine-live',
    path: 'app/src/main/java/com/voiceassist/jarvis/engine/JarvisCommandEngine.kt',
    group: 'NLU & Dispatch',
    language: 'kotlin',
    summary:
      'Complete Hinglish + English Android command engine supporting fuzzy Devanagari/Dual-SIM/Speakerphone calls, Auto-Start Video Recording, YouTube Auto-Play + Local MP3, Open Any App, Notification Readout, Hardware controls, Routines, Timers, and Maps.',
    privilegeNote: 'User-Authorized',
    content: jarvisCommandEngineKt,
  },
  {
    id: 'jarvis-notification-listener-live',
    path: 'app/src/main/java/com/voiceassist/jarvis/notifications/AssistantNotificationListenerService.kt',
    group: 'Notifications & Utilities',
    language: 'kotlin',
    summary:
      'Scans all active status-bar notifications on connect and tracks WhatsApp, Gmail, SMS, Instagram, Telegram, PhonePe, and all other non-ongoing user apps with inline RemoteInput reply support.',
    privilegeNote: 'User-Authorized',
    content: jarvisNotifListenerKt,
  },
  {
    id: 'jarvis-setup-activity-live',
    path: 'app/src/main/java/com/voiceassist/jarvis/ui/SetupActivity.kt',
    group: 'Accessibility & UI',
    language: 'kotlin',
    summary:
      'Android main dashboard with Owner Voice Sensitivity slider (65%-90%), Offline Silent Wake & Floating Overlay toggles, Battery Unrestricted & Audio Storage permissions, and zero-latency "Yes Boss, bataiye" loop.',
    privilegeNote: 'User-Authorized',
    content: setupActivityKt,
  },
  {
    id: 'device-hardware-controller',
    path: 'app/src/main/java/com/voiceassist/jarvis/hardware/DeviceHardwareController.kt',
    group: 'Notifications & Utilities',
    language: 'kotlin',
    summary:
      'Controls Flashlight/Torch (CameraManager), Do Not Disturb, Ringer Mode, Brightness, Media Volume, Wi-Fi/BT settings panels, Battery level, and Bluetooth Earbuds A2DP detection.',
    privilegeNote: 'User-Authorized',
    content: deviceHardwareKt,
  },
  {
    id: 'personal-productivity-store',
    path: 'app/src/main/java/com/voiceassist/jarvis/engine/PersonalProductivityStore.kt',
    group: 'Notifications & Utilities',
    language: 'kotlin',
    summary:
      'Persists Voice Notes & Shopping Lists in SharedPreferences JSON, creates Calendar events via CalendarContract.Events, and launches Google Maps turn-by-turn navigation.',
    privilegeNote: 'User-Authorized',
    content: personalProductivityKt,
  },
  {
    id: 'jarvis-cloud-bridge',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/JarvisCloudBridge.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Hybrid HTTPS bridge for the Online AI Brain (/api/assistant/understand — common-sense Hinglish/English understanding, multi-step actions & live search grounding), YouTube Direct Video ID resolution (/api/assistant/youtube-resolve), and cached Realistic Human HD WAV speech (/api/assistant/tts).',
    privilegeNote: 'User-Authorized',
    content: cloudBridgeKt,
  },
  {
    id: 'jarvis-quick-tile-service',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/JarvisQuickTileService.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Quick Settings TileService providing a 1-tap "Hey Jarvis" trigger directly from the Android notification shade or lock screen without leaving the active app.',
    privilegeNote: 'User-Authorized',
    content: quickTileKt,
  },
  {
    id: 'personal-assistant-vault',
    path: 'app/src/main/java/com/voiceassist/jarvis/engine/PersonalAssistantVault.kt',
    group: 'Notifications & Utilities',
    language: 'kotlin',
    summary:
      'Persistent Android vault for Long-Term Personal Memory, Voice Expense Tracking, Daily Habit Streaks, AlarmManager Exact-Time Speaking Reminders, and JSON Backup/Restore.',
    privilegeNote: 'User-Authorized',
    content: personalAssistantVaultKt,
  },
  {
    id: 'jarvis-reminder-receiver',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/JarvisReminderReceiver.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'BroadcastReceiver triggered by AlarmManager at exact reminder time to post a high-priority notification and speak the reminder aloud via Android TextToSpeech.',
    privilegeNote: 'User-Authorized',
    content: reminderReceiverKt,
  },
];

import deviceHardwareKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/hardware/DeviceHardwareController.kt?raw';
import personalProductivityKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/engine/PersonalProductivityStore.kt?raw';
import cloudBridgeKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/JarvisCloudBridge.kt?raw';
import wakeForegroundKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/JarvisWakeForegroundService.kt?raw';
import quickTileKt from '../../android-app/app/src/main/java/com/voiceassist/jarvis/voice/JarvisQuickTileService.kt?raw';
import type { AndroidSourceFile } from './androidConfigFiles';

export const ANDROID_POWER_SUITE_FILES: AndroidSourceFile[] = [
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
      'Hybrid HTTPS bridge for live Google Search Grounding (/api/assistant/search) and cached Realistic Human HD WAV speech (/api/assistant/tts) with automatic offline fallback.',
    privilegeNote: 'User-Authorized',
    content: cloudBridgeKt,
  },
  {
    id: 'jarvis-wake-foreground-service',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/JarvisWakeForegroundService.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Android 14+ FOREGROUND_SERVICE_MICROPHONE listener that keeps "Hey Jarvis" active in background and wakes SetupActivity on lock screen.',
    privilegeNote: 'User-Authorized',
    content: wakeForegroundKt,
  },
  {
    id: 'jarvis-quick-tile-service',
    path: 'app/src/main/java/com/voiceassist/jarvis/voice/JarvisQuickTileService.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Quick Settings TileService providing a 1-tap "Hey Jarvis" trigger directly from the Android notification shade or lock screen.',
    privilegeNote: 'User-Authorized',
    content: quickTileKt,
  },
];

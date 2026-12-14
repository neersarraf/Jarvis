export interface AndroidSourceFile {
  id: string;
  path: string;
  group:
    | 'Manifest & Config'
    | 'Voice Services'
    | 'NLU & Dispatch'
    | 'Notifications & Utilities'
    | 'Auto-Update & CI/CD'
    | 'Accessibility & UI';
  language: 'xml' | 'kotlin' | 'yaml';
  summary: string;
  privilegeNote: 'User-Authorized' | 'Includes System-Only Reference' | 'Opt-In Accessibility';
  content: string;
}

export const ANDROID_CONFIG_FILES: AndroidSourceFile[] = [
  {
    id: 'manifest',
    path: 'app/src/main/AndroidManifest.xml',
    group: 'Manifest & Config',
    language: 'xml',
    summary: 'Declares runtime permissions, SET_ALARM, API 30+ <queries>, VoiceInteractionService, NotificationListenerService, and optional AccessibilityService.',
    privilegeNote: 'Includes System-Only Reference',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="com.voiceassist.app">

    <!-- User-authorized runtime & normal permissions -->
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.CALL_PHONE" />
    <uses-permission android:name="android.permission.SEND_SMS" />
    <uses-permission android:name="android.permission.READ_CONTACTS" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="com.android.alarm.permission.SET_ALARM" />
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />

    <!--
      System-signature permissions (UNAVAILABLE to third-party apps):
      - android.permission.CAPTURE_AUDIO_HOTWORD (DSP screen-off wake word)
      - android.permission.MANAGE_HOTWORD_DETECTION (API 31+ HotwordDetectionService)
      - android.permission.CALL_PRIVILEGED (Direct emergency calling)
      - android.permission.MODIFY_PHONE_STATE (Cellular / airplane toggles)
    -->

    <!-- Android 11+ (API 30+) package visibility without QUERY_ALL_PACKAGES -->
    <queries>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
        <intent>
            <action android:name="android.speech.RecognitionService" />
        </intent>
        <intent>
            <action android:name="android.intent.action.TTS_SERVICE" />
        </intent>
        <package android:name="com.whatsapp" />
        <package android:name="com.whatsapp.w4b" />
    </queries>

    <application
        android:allowBackup="false"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.VoiceAssist">

        <activity
            android:name=".ui.SetupActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.ASSIST" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
        </activity>

        <!-- Primary VoiceInteractionService bound only by system_server -->
        <service
            android:name=".voice.AssistantVoiceInteractionService"
            android:exported="true"
            android:label="@string/app_name"
            android:permission="android.permission.BIND_VOICE_INTERACTION">
            <meta-data
                android:name="android.voice_interaction"
                android:resource="@xml/interaction_service" />
            <intent-filter>
                <action android:name="android.service.voice.VoiceInteractionService" />
            </intent-filter>
        </service>

        <!-- Dedicated process for overlay UI, ASR, and command execution -->
        <service
            android:name=".voice.AssistantSessionService"
            android:exported="true"
            android:permission="android.permission.BIND_VOICE_INTERACTION"
            android:process=":session" />

        <!-- Required companion for cross-version interaction_service.xml validation -->
        <service
            android:name=".voice.AssistantRecognitionService"
            android:exported="true"
            android:permission="android.permission.RECORD_AUDIO">
            <intent-filter>
                <action android:name="android.speech.RecognitionService" />
                <category android:name="android.intent.category.DEFAULT" />
            </intent-filter>
        </service>

        <!-- Reads Gmail, WhatsApp, and SMS notifications & enables RemoteInput voice replies -->
        <service
            android:name=".notifications.AssistantNotificationListenerService"
            android:exported="true"
            android:label="@string/notification_listener_label"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>

        <!-- Optional opt-in Accessibility helper for hands-free WhatsApp Send -->
        <service
            android:name=".accessibility.WhatsAppAccessibilityService"
            android:exported="false"
            android:label="@string/whatsapp_a11y_label"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/whatsapp_accessibility_config" />
        </service>

        <!-- FileProvider for secure in-app APK update installation -->
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_provider_paths" />
        </provider>
    </application>
</manifest>`,
  },
  {
    id: 'interaction-xml',
    path: 'app/src/main/res/xml/interaction_service.xml',
    group: 'Manifest & Config',
    language: 'xml',
    summary: 'Enables system assist invocation and keyguard lock-screen overlay mounting via supportsLaunchVoiceAssistFromKeyguard.',
    privilegeNote: 'User-Authorized',
    content: `<?xml version="1.0" encoding="utf-8"?>
<voice-interaction-service
    xmlns:android="http://schemas.android.com/apk/res/android"
    android:sessionService="com.voiceassist.app.voice.AssistantSessionService"
    android:recognitionService="com.voiceassist.app.voice.AssistantRecognitionService"
    android:settingsActivity="com.voiceassist.app.ui.SetupActivity"
    android:supportsAssist="true"
    android:supportsLaunchVoiceAssistFromKeyguard="true"
    android:supportsLocalInteraction="true" />
<!--
  Note: android:hotwordDetectionService is intentionally omitted because
  DSP screen-off hotword requires system-signature MANAGE_HOTWORD_DETECTION.
-->`,
  },
  {
    id: 'a11y-xml',
    path: 'app/src/main/res/xml/whatsapp_accessibility_config.xml',
    group: 'Manifest & Config',
    language: 'xml',
    summary: 'Scoped strictly to WhatsApp package events for optional one-shot send confirmation.',
    privilegeNote: 'Opt-In Accessibility',
    content: `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service
    xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows"
    android:canRetrieveWindowContent="true"
    android:description="@string/whatsapp_a11y_description"
    android:notificationTimeout="150"
    android:packageNames="com.whatsapp,com.whatsapp.w4b" />`,
  },
  {
    id: 'gradle',
    path: 'app/build.gradle.kts',
    group: 'Manifest & Config',
    language: 'kotlin',
    summary: 'Module Gradle setup targeting API 35 (minSdk 26) with Kotlin Coroutines and AndroidX Core.',
    privilegeNote: 'User-Authorized',
    content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.voiceassist.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.voiceassist.jarvis"
        minSdk = 26
        targetSdk = 35
        // Automatically overridden by GitHub Actions: -PversionCode=... -PversionName=...
        versionCode = (project.findProperty("versionCode") as String?)?.toIntOrNull() ?: 1
        versionName = (project.findProperty("versionName") as String?) ?: "1.0.1"
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        create("release") {
            val keystoreFile = file("release-keystore.jks")
            if (keystoreFile.exists()) {
                storeFile = keystoreFile
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS")
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.10.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}`,
  },
];

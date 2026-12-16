package com.voiceassist.jarvis.voice

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.voiceassist.jarvis.R
import com.voiceassist.jarvis.engine.JarvisCommandEngine
import com.voiceassist.jarvis.ui.JarvisFloatingOverlayController
import com.voiceassist.jarvis.ui.SetupActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * 100% Standalone Background Hands-Free Voice Assistant Service (Android 14+ FOREGROUND_SERVICE_MICROPHONE).
 *
 * Works even when the app is completely closed, minimized, or over any other app:
 *  1) Uses OfflineWakeSpotter (silent 16kHz PCM ring buffer, zero beep spam) when "Hey Jarvis" templates are enrolled,
 *     verifying BOTH wake phrase AND Owner Voiceprint in a single pass (<50ms). Falls back seamlessly to system
 *     SpeechRecognizer standby if templates are not enrolled yet.
 *  2) Holds a lightweight PARTIAL_WAKE_LOCK during standby & auto-pauses whenever a phone call is active.
 *  3) Shows JarvisFloatingOverlayController on top of any open app ("Yes Boss, bataiye — Listening...").
 *  4) Speaks "Yes Boss, bataiye" via zero-latency TTS -> immediately opens command mic -> executes command directly
 *     (Call, Auto-Start Video Record, Auto-Play YouTube / Offline MP3, Open Any App, Read Notifications, etc.).
 */
class JarvisWakeForegroundService : Service(), TextToSpeech.OnInitListener {

    private enum class ListenState { WAKE_STANDBY, COMMAND_LISTEN, PAUSED_FOR_UI }

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val mainHandler = Handler(Looper.getMainLooper())

    private lateinit var profileManager: VoiceProfileManager
    private lateinit var voiceVerifier: SpeakerVoiceVerifier
    private lateinit var voiceRecorder: OwnerVoiceRecorder
    private lateinit var offlineWakeSpotter: OfflineWakeSpotter
    private lateinit var floatingOverlay: JarvisFloatingOverlayController
    private lateinit var commandEngine: JarvisCommandEngine
    private lateinit var cloudBridge: JarvisCloudBridge

    private var wakeLock: PowerManager.WakeLock? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var recognizer: SpeechRecognizer? = null
    private var state: ListenState = ListenState.WAKE_STANDBY
    private var isActive = false
    private var wakeHandledInCurrentCycle = false

    override fun onCreate() {
        super.onCreate()
        profileManager = VoiceProfileManager(this)
        voiceVerifier = SpeakerVoiceVerifier(this)
        voiceRecorder = OwnerVoiceRecorder(this)
        offlineWakeSpotter = OfflineWakeSpotter(this, voiceVerifier, profileManager)
        floatingOverlay = JarvisFloatingOverlayController(this)
        commandEngine = JarvisCommandEngine(this, profileManager)
        cloudBridge = JarvisCloudBridge(this)
        tts = TextToSpeech(this, this)
        ensureNotificationChannel()
    }

    override fun onInit(status: Int) {
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) {
            tts?.let { engine ->
                profileManager.applyToTts(engine)
                engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onError(utteranceId: String?) {
                        mainHandler.post { handleTtsFinished(utteranceId) }
                    }
                    override fun onDone(utteranceId: String?) {
                        mainHandler.post { handleTtsFinished(utteranceId) }
                    }
                })
            }
        }
    }

    private fun handleTtsFinished(utteranceId: String?) {
        if (!isActive || state == ListenState.PAUSED_FOR_UI) return
        when (utteranceId) {
            UTT_LISTEN_COMMAND -> {
                state = ListenState.COMMAND_LISTEN
                val msg = "Yes Boss, bataiye — Mic OPEN, apna command boliye!"
                updateNotification(msg)
                showOverlayIfEnabled(
                    title = "${profileManager.assistantDisplayName()} · Listening",
                    subtitle = "Mic OPEN — Call, Video Record, Song, Open App...",
                    accentHex = "#10B981"
                )
                scheduleCommandRecognizer(delayMs = 100L)
            }
            else -> {
                state = ListenState.WAKE_STANDBY
                updateNotification("Say \"Hey ${profileManager.assistantDisplayName()}\" anytime (Background Ready)")
                enterWakeStandby(delayMs = 350L)
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_PAUSE_FOR_UI -> {
                state = ListenState.PAUSED_FOR_UI
                mainHandler.removeCallbacksAndMessages(null)
                offlineWakeSpotter.stop()
                destroyRecognizer()
                floatingOverlay.dismiss()
                releaseWakeLock()
                return START_STICKY
            }
            ACTION_RESUME_AFTER_UI -> {
                if (isActive) {
                    acquireWakeLock()
                    state = ListenState.WAKE_STANDBY
                    updateNotification("Say \"Hey ${profileManager.assistantDisplayName()}\" anytime (Background Ready)")
                    enterWakeStandby(delayMs = 400L)
                }
                return START_STICKY
            }
            ACTION_TRIGGER_LISTEN_NOW -> {
                if (!ensureForegroundStarted()) return START_NOT_STICKY
                offlineWakeSpotter.stop()
                destroyRecognizer()
                proceedAfterWakeVerified(remainder = "")
                return START_STICKY
            }
        }

        if (!ensureForegroundStarted()) return START_NOT_STICKY

        acquireWakeLock()
        state = ListenState.WAKE_STANDBY
        updateNotification("Say \"Hey ${profileManager.assistantDisplayName()}\" anytime (Background Ready)")
        enterWakeStandby(delayMs = 250L)
        return START_STICKY
    }

    private fun ensureForegroundStarted(): Boolean {
        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasMic) {
            stopSelf()
            return false
        }

        val notification = buildForegroundNotification(
            "Say \"Hey ${profileManager.assistantDisplayName()}\" anytime (Background Ready)"
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        isActive = true
        isRunning = true
        return true
    }

    private fun acquireWakeLock() {
        if (wakeLock?.isHeld == true) return
        runCatching {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Jarvis::OfflineWakeLock").apply {
                setReferenceCounted(false)
                acquire(6L * 60L * 60L * 1000L)
            }
        }
    }

    private fun releaseWakeLock() {
        runCatching {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        }
        wakeLock = null
    }

    private fun isPhoneCallActive(): Boolean {
        val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
        return am.mode == AudioManager.MODE_IN_CALL ||
            am.mode == AudioManager.MODE_IN_COMMUNICATION ||
            am.mode == AudioManager.MODE_RINGTONE
    }

    private fun isNetworkAvailable(): Boolean {
        return runCatching {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        }.getOrDefault(false)
    }

    private fun enterWakeStandby(delayMs: Long) {
        if (!isActive || state == ListenState.PAUSED_FOR_UI) return
        mainHandler.removeCallbacksAndMessages(null)
        mainHandler.postDelayed({
            if (!isActive || state == ListenState.PAUSED_FOR_UI) return@postDelayed
            if (isPhoneCallActive()) {
                enterWakeStandby(delayMs = 1500L)
                return@postDelayed
            }

            val cfg = profileManager.load()
            if (cfg.offlineAudioWakeEnabled && voiceVerifier.hasWakeTemplates()) {
                // Silent, zero-beep offline 16kHz PCM ring buffer with instant single-pass voice match!
                destroyRecognizer()
                updateNotification("Offline Wake Ready — Say \"Hey ${profileManager.assistantDisplayName()}\"")
                offlineWakeSpotter.start(serviceScope, object : OfflineWakeSpotter.Listener {
                    override fun onWakeVerified(speakerPct: Int, wakePct: Int) {
                        mainHandler.post {
                            if (!isActive || state == ListenState.PAUSED_FOR_UI) return@post
                            updateNotification("Owner Verified ($speakerPct%) — Yes Boss, bataiye!")
                            proceedAfterWakeVerified(remainder = "")
                        }
                    }

                    override fun onSpeakerRejected(speakerPct: Int, wakePct: Int) {
                        mainHandler.post {
                            if (!isActive || state == ListenState.PAUSED_FOR_UI) return@post
                            profileManager.playCue(SoundCue.ERROR)
                            updateNotification("Voice Lock Blocked ($speakerPct%) — Owner voice mismatch")
                            showOverlayIfEnabled(
                                title = "Voice Lock Rejected ($speakerPct%)",
                                subtitle = "Sirf owner ki awaaz par Jarvis unlock hota hai.",
                                accentHex = "#F59E0B",
                                autoDismissMs = 2400L
                            )
                        }
                    }
                })
            } else {
                // Fallback to system SpeechRecognizer standby until user records 3 "Hey Jarvis" samples
                offlineWakeSpotter.stop()
                startSystemRecognizer(forCommand = false)
            }
        }, delayMs)
    }

    private fun scheduleCommandRecognizer(delayMs: Long) {
        if (!isActive || state == ListenState.PAUSED_FOR_UI) return
        mainHandler.removeCallbacksAndMessages(null)
        offlineWakeSpotter.stop()
        mainHandler.postDelayed({ startSystemRecognizer(forCommand = true) }, delayMs)
    }

    private fun destroyRecognizer() {
        runCatching { recognizer?.cancel() }
        runCatching { recognizer?.destroy() }
        recognizer = null
    }

    private fun startSystemRecognizer(forCommand: Boolean) {
        if (!isActive || state == ListenState.PAUSED_FOR_UI) return
        if (isPhoneCallActive()) {
            enterWakeStandby(delayMs = 1500L)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return

        runCatching {
            destroyRecognizer()
            wakeHandledInCurrentCycle = false

            val systemComponent = resolveSystemRecognizerComponent(this)
            val sr = if (systemComponent != null) {
                SpeechRecognizer.createSpeechRecognizer(this, systemComponent)
            } else {
                SpeechRecognizer.createSpeechRecognizer(this)
            }
            recognizer = sr

            val localeTag = profileManager.load().speechLocaleTag
            val listenIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, localeTag)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
                if (!isNetworkAvailable()) {
                    putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                }
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, if (forCommand) 2000L else 1200L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, if (forCommand) 1800L else 1000L)
            }

            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    if (forCommand) {
                        profileManager.playCue(SoundCue.WAKE)
                    }
                }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {
                    if (forCommand) {
                        val norm = ((rmsdB + 2f) / 12f).coerceIn(0.05f, 1f)
                        floatingOverlay.updateAudioLevel(norm)
                    }
                }
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}

                override fun onError(error: Int) {
                    if (!isActive || state == ListenState.PAUSED_FOR_UI) return
                    if (forCommand) {
                        state = ListenState.WAKE_STANDBY
                        updateNotification("Awaaz clear nahi aayi. Dobara \"Hey ${profileManager.assistantDisplayName()}\" boliye.")
                        showOverlayIfEnabled(
                            title = "${profileManager.assistantDisplayName()} · Standby",
                            subtitle = "Awaaz clear nahi aayi — dobara \"Hey Jarvis\" boliye.",
                            accentHex = "#F59E0B",
                            autoDismissMs = 2000L
                        )
                        enterWakeStandby(delayMs = 900L)
                    } else {
                        val backoff = if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) 1500L else 700L
                        enterWakeStandby(delayMs = backoff)
                    }
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    if (forCommand) {
                        if (partial.isNotBlank()) {
                            showOverlayIfEnabled(
                                title = "${profileManager.assistantDisplayName()} · Listening",
                                subtitle = "\"$partial\"",
                                accentHex = "#10B981"
                            )
                        }
                        return
                    }
                    if (wakeHandledInCurrentCycle) return
                    if (isPureWakePhrase(partial)) {
                        wakeHandledInCurrentCycle = true
                        destroyRecognizer()
                        onWakeDetectedFromSpeechRecognizer(partial)
                    }
                }

                override fun onResults(results: Bundle?) {
                    if (wakeHandledInCurrentCycle) return
                    val candidates = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        .orEmpty()
                    val spoken = candidates.firstOrNull()?.trim().orEmpty()

                    if (forCommand) {
                        destroyRecognizer()
                        if (spoken.isNotBlank()) {
                            executeCommandInBackground(spoken)
                        } else {
                            floatingOverlay.dismiss()
                            state = ListenState.WAKE_STANDBY
                            enterWakeStandby(delayMs = 500L)
                        }
                        return
                    }

                    val matchedWake = candidates.firstOrNull { containsWakePhrase(it) }
                    if (matchedWake != null) {
                        wakeHandledInCurrentCycle = true
                        destroyRecognizer()
                        onWakeDetectedFromSpeechRecognizer(matchedWake)
                    } else if (isActive && state != ListenState.PAUSED_FOR_UI) {
                        enterWakeStandby(delayMs = 350L)
                    }
                }
            })

            sr.startListening(listenIntent)
        }.onFailure {
            if (isActive && state != ListenState.PAUSED_FOR_UI) {
                state = ListenState.WAKE_STANDBY
                enterWakeStandby(delayMs = 1500L)
            }
        }
    }

    private fun containsWakePhrase(text: String): Boolean {
        val lower = text.lowercase(Locale.ROOT).trim()
        val assistant = profileManager.assistantDisplayName().lowercase(Locale.ROOT)
        return lower.contains("jarvis") ||
            lower.contains("friday") ||
            lower.contains("jarvish") ||
            lower.contains("जार्विस") ||
            lower.contains(assistant)
    }

    private fun isPureWakePhrase(text: String): Boolean {
        val lower = text.lowercase(Locale.ROOT).trim()
        return Regex("^(hey|ok|okay|hello|hi|suno)?\\s*(jarvis|jarvish|friday|जार्विस)[,!?.\\s]*$")
            .matches(lower)
    }

    private fun stripWakePhrase(text: String): String {
        return text.trim()
            .replace(Regex("^(hey\\s+|ok\\s+|okay\\s+|hello\\s+|hi\\s+|suno\\s+)?(jarvis|jarvish|friday|जार्विस)[,!?.\\s]*", RegexOption.IGNORE_CASE), "")
            .trim()
    }

    private fun onWakeDetectedFromSpeechRecognizer(rawSpoken: String) {
        val cfg = profileManager.load()
        val remainder = stripWakePhrase(rawSpoken)

        if (cfg.ownerOnlyVoiceLock && voiceVerifier.isEnrolled()) {
            updateNotification("Owner Voice Check... Boliye 'Yes Boss' (1.4s)")
            showOverlayIfEnabled(
                title = "Owner Voice Check",
                subtitle = "Verifying your voiceprint...",
                accentHex = "#F59E0B"
            )
            profileManager.playCue(SoundCue.WAKE)
            serviceScope.launch {
                when (val capture = voiceRecorder.recordSample(durationMs = 1400)) {
                    is VoiceCaptureResult.Success -> {
                        val match = voiceVerifier.verify(capture.pcmSamples, cfg.voiceMatchThreshold)
                        val pct = (match.similarity * 100).toInt()
                        if (match.verified) {
                            proceedAfterWakeVerified(remainder)
                        } else {
                            profileManager.playCue(SoundCue.ERROR)
                            updateNotification("Voice Lock Rejected ($pct%) — Sirf owner ki awaaz allow hai.")
                            showOverlayIfEnabled(
                                title = "Voice Lock Rejected ($pct%)",
                                subtitle = "Sirf owner ki awaaz par command chalega.",
                                accentHex = "#EF4444",
                                autoDismissMs = 2600L
                            )
                            speakBackground("Voice match nahi hua. Sirf owner ki awaaz par command chalega.", listenAfter = false)
                        }
                    }
                    is VoiceCaptureResult.Error -> {
                        profileManager.playCue(SoundCue.ERROR)
                        floatingOverlay.dismiss()
                        state = ListenState.WAKE_STANDBY
                        enterWakeStandby(delayMs = 700L)
                    }
                }
            }
            return
        }

        proceedAfterWakeVerified(remainder)
    }

    private fun proceedAfterWakeVerified(remainder: String) {
        profileManager.playCue(SoundCue.WAKE)
        if (remainder.isNotBlank()) {
            executeCommandInBackground(remainder)
        } else {
            val ack = profileManager.load().greetingPrefix.ifBlank { "Yes Boss" }
            val promptLine = "$ack, bataiye"
            updateNotification("$promptLine — Opening Mic...")
            showOverlayIfEnabled(
                title = "${profileManager.assistantDisplayName()} · $promptLine",
                subtitle = "Opening microphone for your command...",
                accentHex = "#10B981"
            )
            speakBackground(promptLine, listenAfter = true)
        }
    }

    private fun executeCommandInBackground(utterance: String) {
        updateNotification("Executing: \"$utterance\"")
        showOverlayIfEnabled(
            title = "${profileManager.assistantDisplayName()} · Working",
            subtitle = "\"$utterance\"",
            accentHex = "#10B981"
        )
        val cfg = profileManager.load()

        // If user asked for a specific online YouTube song, resolve direct watch?v=... URL for auto-play!
        val ytDirectQuery = commandEngine.extractOnlineSongAutoPlayQuery(utterance)
        if (ytDirectQuery != null && cfg.hybridCloudEnabled && isNetworkAvailable()) {
            serviceScope.launch {
                val directUrl = cloudBridge.resolveYoutubeVideoUrl(cfg.hybridCloudUrl, ytDirectQuery)
                val result = commandEngine.launchResolvedYouTubeOrSearch(ytDirectQuery, directUrl)
                finishCommandOutput(result)
            }
            return
        }

        if (cfg.hybridCloudEnabled && commandEngine.isLiveWebOrWeatherQuery(utterance)) {
            serviceScope.launch {
                val live = cloudBridge.searchLive(
                    baseUrl = cfg.hybridCloudUrl,
                    query = utterance,
                    assistantName = profileManager.assistantDisplayName(),
                    locale = cfg.speechLocaleTag
                )
                if (live != null) {
                    val reply = profileManager.formatReply(live.spokenReply)
                    profileManager.playCue(SoundCue.CONFIRM)
                    updateNotification(reply)
                    showOverlayIfEnabled(
                        title = "${profileManager.assistantDisplayName()} · Live Search",
                        subtitle = reply,
                        accentHex = "#10B981",
                        autoDismissMs = 3500L
                    )
                    speakBackground(reply, listenAfter = false)
                } else {
                    runLocalBackgroundCommand(utterance)
                }
            }
            return
        }

        runLocalBackgroundCommand(utterance)
    }

    private fun runLocalBackgroundCommand(utterance: String) {
        val result = commandEngine.execute(utterance)
        finishCommandOutput(result)
    }

    private fun finishCommandOutput(result: com.voiceassist.jarvis.engine.JarvisActionOutput) {
        profileManager.playCue(if (result.success) SoundCue.CONFIRM else SoundCue.ERROR)
        updateNotification("${result.statusBadge}: ${result.spokenText}")
        showOverlayIfEnabled(
            title = result.statusBadge,
            subtitle = result.spokenText,
            accentHex = if (result.success) "#10B981" else "#F59E0B",
            autoDismissMs = if (result.autoListenFollowUp) 0L else 2800L
        )
        speakBackground(result.spokenText, listenAfter = result.autoListenFollowUp)
    }

    private fun showOverlayIfEnabled(
        title: String,
        subtitle: String,
        accentHex: String,
        autoDismissMs: Long = 0L
    ) {
        if (!profileManager.load().floatingOverlayEnabled) return
        floatingOverlay.show(
            title = title,
            subtitle = subtitle,
            accentHex = accentHex,
            autoDismissMs = autoDismissMs,
            onDismissTapped = {
                destroyRecognizer()
                state = ListenState.WAKE_STANDBY
                enterWakeStandby(delayMs = 500L)
            }
        )
    }

    private fun speakBackground(text: String, listenAfter: Boolean) {
        val cfg = profileManager.load()
        val uttId = if (listenAfter) UTT_LISTEN_COMMAND else UTT_NORMAL

        if (!listenAfter && cfg.hybridCloudEnabled && cfg.hdNaturalVoicePreferred && cfg.hybridCloudUrl.startsWith("https://")) {
            serviceScope.launch {
                val played = cloudBridge.speakWithHdVoice(
                    baseUrl = cfg.hybridCloudUrl,
                    text = text,
                    gender = cfg.gender,
                    locale = cfg.speechLocaleTag,
                    onComplete = { handleTtsFinished(uttId) }
                )
                if (!played) speakLocalTts(text, uttId)
            }
            return
        }

        speakLocalTts(text, uttId)
    }

    private fun speakLocalTts(text: String, uttId: String) {
        val engine = tts
        if (ttsReady && engine != null) {
            profileManager.applyToTts(engine)
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, uttId)
        } else {
            mainHandler.postDelayed({ handleTtsFinished(uttId) }, 650L)
        }
    }

    private fun updateNotification(contentText: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIFICATION_ID, buildForegroundNotification(contentText))
    }

    private fun buildForegroundNotification(contentText: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, SetupActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val listenNowIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, JarvisWakeForegroundService::class.java).setAction(ACTION_TRIGGER_LISTEN_NOW),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, JarvisWakeForegroundService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val assistantName = profileManager.assistantDisplayName()
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentTitle("$assistantName Hands-Free Active")
            .setContentText(contentText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(contentText))
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(0, "Speak Now", listenNowIntent)
            .addAction(0, "Stop", stopIntent)
            .build()
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Jarvis Wake Listener",
                NotificationManager.IMPORTANCE_LOW
            )
            nm.createNotificationChannel(channel)
        }
    }

    override fun onDestroy() {
        isActive = false
        isRunning = false
        serviceScope.cancel()
        mainHandler.removeCallbacksAndMessages(null)
        offlineWakeSpotter.stop()
        destroyRecognizer()
        floatingOverlay.dismiss()
        releaseWakeLock()
        cloudBridge.stopPlayback()
        tts?.stop()
        tts?.shutdown()
        tts = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val CHANNEL_ID = "jarvis_wake_service_channel"
        const val NOTIFICATION_ID = 4101
        const val ACTION_STOP = "com.voiceassist.jarvis.ACTION_STOP_WAKE"
        const val ACTION_PAUSE_FOR_UI = "com.voiceassist.jarvis.ACTION_PAUSE_FOR_UI"
        const val ACTION_RESUME_AFTER_UI = "com.voiceassist.jarvis.ACTION_RESUME_AFTER_UI"
        const val ACTION_TRIGGER_LISTEN_NOW = "com.voiceassist.jarvis.ACTION_TRIGGER_LISTEN_NOW"
        const val EXTRA_WAKE_UTTERANCE = "extra_wake_utterance"

        private const val UTT_NORMAL = "jarvis_bg_normal"
        private const val UTT_LISTEN_COMMAND = "jarvis_bg_listen_cmd"

        @Volatile
        var isRunning: Boolean = false
            private set

        fun start(context: Context) {
            val intent = Intent(context, JarvisWakeForegroundService::class.java)
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, JarvisWakeForegroundService::class.java))
        }

        fun pauseForForegroundUi(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, JarvisWakeForegroundService::class.java).setAction(ACTION_PAUSE_FOR_UI)
            runCatching { context.startService(intent) }
        }

        fun resumeAfterForegroundUi(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, JarvisWakeForegroundService::class.java).setAction(ACTION_RESUME_AFTER_UI)
            runCatching { context.startService(intent) }
        }

        fun triggerListenNow(context: Context) {
            val intent = Intent(context, JarvisWakeForegroundService::class.java).setAction(ACTION_TRIGGER_LISTEN_NOW)
            ContextCompat.startForegroundService(context, intent)
        }

        fun resolveSystemRecognizerComponent(context: Context): ComponentName? {
            val pm = context.packageManager
            val services = pm.queryIntentServices(
                Intent("android.speech.RecognitionService"),
                0
            )
            val preferred = services.firstOrNull {
                val pkg = it.serviceInfo.packageName
                pkg != context.packageName && (
                    pkg.contains("googlequicksearchbox") ||
                        pkg.contains("google.android.tts") ||
                        pkg.contains("google.android.as")
                    )
            } ?: services.firstOrNull { it.serviceInfo.packageName != context.packageName }

            return preferred?.let {
                ComponentName(it.serviceInfo.packageName, it.serviceInfo.name)
            }
        }
    }
}

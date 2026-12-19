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
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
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

/**
 * 100% Standalone Background Hands-Free Voice Assistant Service (Android 14+ FOREGROUND_SERVICE_MICROPHONE).
 *
 * Works completely hands-free WITHOUT pressing Power Key or opening the app:
 *  1) Listens directly for "Hey Jarvis" / "हे जर्विस" using OfflineWakeSpotter (silent 16kHz PCM
 *     with 250ms pre-roll + instant owner voice match) when enrolled, OR ReliableSpeechRecognizerHelper
 *     multi-provider wake cycle when not yet enrolled.
 *  2) Releases mic hardware cleanly before TTS speaks "Yes Boss, bataiye", then waits 280ms for
 *     speaker echo clearance before opening ReliableSpeechRecognizerHelper.CommandSession (zero
 *     beep-in-mic, automatic provider failover, 5.5s speech window, and partial-transcript rescue).
 *  3) Shows JarvisFloatingOverlayController on top of any open app with live audio waveform & text.
 *  4) Executes the spoken command immediately (Call, Video Record, Music, Open App, Notifications, etc.)
 *     and seamlessly returns to hands-free "Hey Jarvis" standby.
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
    private var wakeCycle: ReliableSpeechRecognizerHelper.WakeCycle? = null
    private var commandSession: ReliableSpeechRecognizerHelper.CommandSession? = null
    private var wakeProviderRotation = 0
    private var state: ListenState = ListenState.WAKE_STANDBY
    private var isActive = false
    private val recentBgTurns = mutableListOf<Pair<String, String>>()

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
                val msg = "Mic OPEN — Aap boliye, main sun raha hoon..."
                updateNotification(msg)
                showOverlayIfEnabled(
                    title = "${profileManager.assistantDisplayName()} · Listening",
                    subtitle = "Mic OPEN — Boliye, main sun raha hoon...",
                    accentHex = "#10B981"
                )
                // 280ms post-TTS silence buffer so Android speaker echo clears before mic opens
                scheduleCommandRecognizer(delayMs = 280L)
            }
            else -> {
                state = ListenState.WAKE_STANDBY
                updateNotification("Say \"Hey ${profileManager.assistantDisplayName()}\" anytime (Hands-Free Ready)")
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
                stopAllMicConsumers()
                floatingOverlay.dismiss()
                releaseWakeLock()
                return START_STICKY
            }
            ACTION_RESUME_AFTER_UI -> {
                if (isActive) {
                    acquireWakeLock()
                    state = ListenState.WAKE_STANDBY
                    updateNotification("Say \"Hey ${profileManager.assistantDisplayName()}\" anytime (Hands-Free Ready)")
                    enterWakeStandby(delayMs = 450L)
                }
                return START_STICKY
            }
            ACTION_TRIGGER_LISTEN_NOW -> {
                if (!ensureForegroundStarted()) return START_NOT_STICKY
                stopAllMicConsumers()
                proceedAfterWakeVerified(remainder = "")
                return START_STICKY
            }
        }

        if (!ensureForegroundStarted()) return START_NOT_STICKY

        acquireWakeLock()
        state = ListenState.WAKE_STANDBY
        updateNotification("Say \"Hey ${profileManager.assistantDisplayName()}\" anytime (Hands-Free Ready)")
        enterWakeStandby(delayMs = 250L)
        return START_STICKY
    }

    private fun stopAllMicConsumers() {
        offlineWakeSpotter.stop()
        wakeCycle?.cancel()
        wakeCycle = null
        commandSession?.cancel()
        commandSession = null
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
            "Say \"Hey ${profileManager.assistantDisplayName()}\" anytime (Hands-Free Ready)"
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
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
                wakeCycle?.cancel()
                wakeCycle = null
                commandSession?.cancel()
                commandSession = null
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
                                autoDismissMs = 2200L
                            )
                        }
                    }
                })
            } else {
                // Multi-provider wake-word SpeechRecognizer fallback until user enrolls 3 voice samples
                offlineWakeSpotter.stop()
                startWakeSpeechCycle()
            }
        }, delayMs)
    }

    private fun startWakeSpeechCycle() {
        if (!isActive || state == ListenState.PAUSED_FOR_UI) return
        if (isPhoneCallActive()) {
            enterWakeStandby(delayMs = 1500L)
            return
        }
        wakeCycle?.cancel()
        val cfg = profileManager.load()
        val cycle = ReliableSpeechRecognizerHelper.WakeCycle(
            context = this,
            localeTag = cfg.speechLocaleTag,
            assistantName = profileManager.assistantDisplayName(),
            callback = object : ReliableSpeechRecognizerHelper.WakeCallback {
                override fun onWakeDetected(fullSpoken: String) {
                    if (!isActive || state == ListenState.PAUSED_FOR_UI) return
                    wakeCycle = null
                    onWakeDetectedFromSpeechRecognizer(fullSpoken)
                }

                override fun onCycleRestart(delayMs: Long) {
                    if (!isActive || state == ListenState.PAUSED_FOR_UI) return
                    wakeCycle = null
                    wakeProviderRotation++
                    enterWakeStandby(delayMs = delayMs)
                }
            }
        )
        wakeCycle = cycle
        cycle.start(providerIndex = wakeProviderRotation)
    }

    private fun scheduleCommandRecognizer(delayMs: Long) {
        if (!isActive || state == ListenState.PAUSED_FOR_UI) return
        mainHandler.removeCallbacksAndMessages(null)
        stopAllMicConsumers()
        mainHandler.postDelayed({ startReliableCommandListener() }, delayMs)
    }

    private fun startReliableCommandListener() {
        if (!isActive || state == ListenState.PAUSED_FOR_UI) return
        if (isPhoneCallActive()) {
            enterWakeStandby(delayMs = 1500L)
            return
        }

        val cfg = profileManager.load()
        val session = ReliableSpeechRecognizerHelper.CommandSession(
            context = this,
            localeTag = cfg.speechLocaleTag,
            callback = object : ReliableSpeechRecognizerHelper.CommandCallback {
                override fun onReady() {
                    showOverlayIfEnabled(
                        title = "${profileManager.assistantDisplayName()} · Sun Raha Hoon",
                        subtitle = "Abhi boliye — Call, Video, Song, Open App...",
                        accentHex = "#10B981"
                    )
                }

                override fun onRmsChanged(level01: Float) {
                    floatingOverlay.updateAudioLevel(level01)
                }

                override fun onPartial(text: String) {
                    showOverlayIfEnabled(
                        title = "${profileManager.assistantDisplayName()} · Listening",
                        subtitle = "\"$text\"",
                        accentHex = "#10B981"
                    )
                }

                override fun onResult(spoken: String) {
                    commandSession = null
                    executeCommandInBackground(spoken)
                }

                override fun onFailure(errorCode: Int, reason: String) {
                    commandSession = null
                    if (!isActive || state == ListenState.PAUSED_FOR_UI) return
                    state = ListenState.WAKE_STANDBY
                    updateNotification("Ready — Say \"Hey ${profileManager.assistantDisplayName()}\"")
                    showOverlayIfEnabled(
                        title = "${profileManager.assistantDisplayName()} · Standby",
                        subtitle = reason,
                        accentHex = "#F59E0B",
                        autoDismissMs = 1800L
                    )
                    enterWakeStandby(delayMs = 700L)
                }
            }
        )
        commandSession = session
        session.start()
    }

    private fun onWakeDetectedFromSpeechRecognizer(rawSpoken: String) {
        val cfg = profileManager.load()
        val assistant = profileManager.assistantDisplayName()
        val remainder = ReliableSpeechRecognizerHelper.stripWakePhrase(rawSpoken, assistant)

        if (cfg.ownerOnlyVoiceLock && voiceVerifier.isEnrolled()) {
            updateNotification("Owner Voice Check... Boliye 'Yes Boss' (1.3s)")
            showOverlayIfEnabled(
                title = "Owner Voice Check",
                subtitle = "Verifying your voiceprint...",
                accentHex = "#F59E0B"
            )
            serviceScope.launch {
                when (val capture = voiceRecorder.recordSample(durationMs = 1300)) {
                    is VoiceCaptureResult.Success -> {
                        val match = voiceVerifier.verify(capture.pcmSamples, cfg.voiceMatchThreshold)
                        val pct = (match.similarity * 100).toInt()
                        if (match.noSpeechDetected) {
                            floatingOverlay.dismiss()
                            state = ListenState.WAKE_STANDBY
                            enterWakeStandby(delayMs = 500L)
                        } else if (match.verified) {
                            proceedAfterWakeVerified(remainder)
                        } else {
                            profileManager.playCue(SoundCue.ERROR)
                            val detail = if (match.reason.isNotBlank()) " · ${match.reason}" else ""
                            updateNotification("Voice Lock Rejected ($pct%$detail) — Sirf owner ki awaaz allow hai.")
                            showOverlayIfEnabled(
                                title = "Voice Lock Rejected ($pct%)",
                                subtitle = "Sirf owner ki awaaz par command chalega.",
                                accentHex = "#EF4444",
                                autoDismissMs = 2400L
                            )
                            speakBackground("Voice match nahi hua. Sirf owner ki awaaz par command chalega.", listenAfter = false)
                        }
                    }
                    is VoiceCaptureResult.Error -> {
                        floatingOverlay.dismiss()
                        state = ListenState.WAKE_STANDBY
                        enterWakeStandby(delayMs = 600L)
                    }
                }
            }
            return
        }

        proceedAfterWakeVerified(remainder)
    }

    private fun proceedAfterWakeVerified(remainder: String) {
        if (remainder.isNotBlank()) {
            executeCommandInBackground(remainder)
        } else {
            val ack = profileManager.load().greetingPrefix.ifBlank { "Yes Boss" }
            val promptLine = "$ack, bataiye"
            updateNotification("$promptLine — Opening Mic...")
            showOverlayIfEnabled(
                title = "${profileManager.assistantDisplayName()} · $promptLine",
                subtitle = "Mic khul raha hai — command boliye...",
                accentHex = "#10B981"
            )
            speakBackground(promptLine, listenAfter = true)
        }
    }

    private fun executeCommandInBackground(utterance: String) {
        updateNotification("Understanding: \"$utterance\"")
        showOverlayIfEnabled(
            title = "${profileManager.assistantDisplayName()} · AI Brain",
            subtitle = "\"$utterance\"",
            accentHex = "#38BDF8"
        )
        val cfg = profileManager.load()
        val isOnline = ReliableSpeechRecognizerHelper.isNetworkAvailable(this)

        if (cfg.hybridCloudEnabled && isOnline && !commandEngine.isInstantLocalOnlyCommand(utterance)) {
            serviceScope.launch {
                val snapshot = commandEngine.buildDeviceSnapshot()
                val plan = cloudBridge.understandWithAi(
                    baseUrl = cfg.hybridCloudUrl,
                    utterance = utterance,
                    assistantName = profileManager.assistantDisplayName(),
                    greetingPrefix = cfg.greetingPrefix,
                    gender = cfg.gender,
                    locale = cfg.speechLocaleTag,
                    recentTurns = recentBgTurns.takeLast(16),
                    deviceSnapshot = snapshot,
                    depthMode = cfg.aiDepthMode,
                    persona = cfg.aiPersona
                )
                if (plan != null) {
                    val ytQuery = commandEngine.extractYoutubeQueryFromAiPlan(plan)
                    val directYtUrl = if (ytQuery != null) {
                        cloudBridge.resolveYoutubeVideoUrl(cfg.hybridCloudUrl, ytQuery)
                    } else {
                        null
                    }
                    val result = commandEngine.executeAiPlan(plan, directYtUrl)
                    recordBgTurn(utterance, result.spokenText)
                    finishCommandOutput(result, voiceStyleHint = plan.voiceStyleHint)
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
        recordBgTurn(utterance, result.spokenText)
        finishCommandOutput(result, voiceStyleHint = "")
    }

    private fun recordBgTurn(utterance: String, reply: String) {
        if (utterance.isBlank() || reply.isBlank()) return
        recentBgTurns.add(utterance to reply)
        if (recentBgTurns.size > 16) {
            recentBgTurns.removeAt(0)
        }
    }

    private fun finishCommandOutput(
        result: com.voiceassist.jarvis.engine.JarvisActionOutput,
        voiceStyleHint: String = ""
    ) {
        if (result.requestsCameraVision) {
            profileManager.playCue(SoundCue.CONFIRM)
            val openVision = Intent(this, SetupActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra(EXTRA_AUTO_CAMERA_VISION_PROMPT, result.visionPrompt.ifBlank { "Is photo mein kya hai?" })
            }
            runCatching { startActivity(openVision) }
            speakBackground(result.spokenText, listenAfter = false)
            return
        }

        if (result.requestsTranslationText.isNotBlank()) {
            val cfg = profileManager.load()
            val targetLang = result.requestsTranslationTargetLang.ifBlank { "English" }
            serviceScope.launch {
                val translated = cloudBridge.translateLive(cfg.hybridCloudUrl, result.requestsTranslationText, targetLang)
                val spoken = translated?.translatedText?.ifBlank { null }
                    ?: profileManager.formatReply("Live translation abhi available nahi hai.")
                profileManager.playCue(SoundCue.CONFIRM)
                updateNotification("Translated ($targetLang): $spoken")
                showOverlayIfEnabled(
                    title = "Translator · $targetLang",
                    subtitle = spoken,
                    accentHex = "#10B981",
                    autoDismissMs = 3600L
                )
                speakBackground(spoken, listenAfter = false)
            }
            return
        }

        profileManager.playCue(if (result.success) SoundCue.CONFIRM else SoundCue.ERROR)
        updateNotification("${result.statusBadge}: ${result.spokenText}")
        showOverlayIfEnabled(
            title = result.statusBadge,
            subtitle = result.spokenText,
            accentHex = if (result.success) "#10B981" else "#F59E0B",
            autoDismissMs = if (result.autoListenFollowUp) 0L else 2800L
        )
        speakBackground(
            text = result.spokenText,
            listenAfter = result.autoListenFollowUp,
            voiceStyleHint = voiceStyleHint
        )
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
                stopAllMicConsumers()
                state = ListenState.WAKE_STANDBY
                enterWakeStandby(delayMs = 500L)
            }
        )
    }

    private fun speakBackground(text: String, listenAfter: Boolean, voiceStyleHint: String = "") {
        // Release microphone cleanly before speaking so Jarvis NEVER listens to its own speaker output
        stopAllMicConsumers()
        val cfg = profileManager.load()
        val uttId = if (listenAfter) UTT_LISTEN_COMMAND else UTT_NORMAL
        // Keep tiny wake ack ("Yes Boss, bataiye") ultra-instant via local TTS,
        // while using expressive Gemini 3.8 HD Neural Voice for all real conversational replies (even when auto-listening after!).
        val isTinyWakeAck = listenAfter && text.length <= 28

        if (!isTinyWakeAck && cfg.hybridCloudEnabled && cfg.hdNaturalVoicePreferred && cfg.hybridCloudUrl.startsWith("https://")) {
            serviceScope.launch {
                val played = cloudBridge.speakWithHdVoice(
                    baseUrl = cfg.hybridCloudUrl,
                    text = text,
                    gender = cfg.gender,
                    locale = cfg.speechLocaleTag,
                    voiceStyleHint = voiceStyleHint,
                    expressiveMode = cfg.expressiveVoiceEnabled,
                    onComplete = { handleTtsFinished(uttId) }
                )
                if (!played) speakLocalTts(text, uttId)
            }
            return
        }

        speakLocalTts(text, uttId)
    }

    private fun speakLocalTts(text: String, uttId: String) {
        stopAllMicConsumers()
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
        stopAllMicConsumers()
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
        const val EXTRA_AUTO_CAMERA_VISION_PROMPT = "extra_auto_camera_vision_prompt"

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
            return ReliableSpeechRecognizerHelper.resolveProviders(context)
                .firstOrNull { it.component != null }
                ?.component
        }
    }
}

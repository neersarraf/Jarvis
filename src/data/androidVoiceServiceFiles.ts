import type { AndroidSourceFile } from './androidConfigFiles';

export const ANDROID_VOICE_SERVICE_FILES: AndroidSourceFile[] = [
  {
    id: 'vis',
    path: 'app/src/main/java/com/voiceassist/app/voice/AssistantVoiceInteractionService.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary: 'System-bound daemon receiving Keyguard voice triggers (onLaunchVoiceAssistFromKeyguard) and launching sessions via showSession().',
    privilegeNote: 'Includes System-Only Reference',
    content: `package com.voiceassist.app.voice

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import android.util.Log
import androidx.core.content.ContextCompat

class AssistantVoiceInteractionService : VoiceInteractionService() {

    companion object {
        private const val TAG = "AssistantVIS"
        const val ACTION_TRIGGER_SESSION = "com.voiceassist.app.ACTION_TRIGGER_SESSION"
        const val EXTRA_FROM_KEYGUARD = "extra_from_keyguard"
    }

    private var ready = false

    private val internalTrigger = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == ACTION_TRIGGER_SESSION && ready) {
                openSession(fromKeyguard = false)
            }
        }
    }

    override fun onReady() {
        super.onReady()
        ready = true
        ContextCompat.registerReceiver(
            this,
            internalTrigger,
            IntentFilter(ACTION_TRIGGER_SESSION),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        // System-signature guard: CAPTURE_AUDIO_HOTWORD is denied for third-party apps.
        val hasHotword = ContextCompat.checkSelfPermission(
            this,
            "android.permission.CAPTURE_AUDIO_HOTWORD"
        ) == PackageManager.PERMISSION_GRANTED

        if (!hasHotword) {
            Log.i(TAG, "Standard assistant mode active (no DSP hotword privilege).")
        }
    }

    // [USER-AUTHORIZED] Triggered by Android when user invokes assist on lock screen
    override fun onLaunchVoiceAssistFromKeyguard() {
        if (!ready) return
        openSession(fromKeyguard = true)
    }

    private fun openSession(fromKeyguard: Boolean) {
        val args = Bundle().apply { putBoolean(EXTRA_FROM_KEYGUARD, fromKeyguard) }
        showSession(args, VoiceInteractionSession.SHOW_WITH_ASSIST)
    }

    override fun onShutdown() {
        ready = false
        runCatching { unregisterReceiver(internalTrigger) }
        super.onShutdown()
    }
}

class AssistantRecognitionService : RecognitionService() {
    override fun onStartListening(recognizerIntent: Intent, listener: Callback) {
        listener.error(SpeechRecognizer.ERROR_CLIENT)
    }
    override fun onCancel(listener: Callback) = Unit
    override fun onStopListening(listener: Callback) = Unit
}`,
  },
  {
    id: 'session',
    path: 'app/src/main/java/com/voiceassist/app/voice/AssistantSession.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary: 'VoiceInteractionSessionService factory and VoiceInteractionSession overlay handling SpeechRecognizer, TTS, Direct Boot checks, confirmation turns, and startAssistantActivity().',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.voice

import android.Manifest
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.UserManager
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import com.voiceassist.app.action.ActionResult
import com.voiceassist.app.action.CommandDispatcher
import com.voiceassist.app.action.ExecutionContext
import com.voiceassist.app.nlu.CommandParser
import com.voiceassist.app.nlu.VoiceCommand
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import java.util.UUID

class AssistantSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession = AssistantSession(this)
}

class AssistantSession(context: Context) : VoiceInteractionSession(context) {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val keyguard by lazy { context.getSystemService(KeyguardManager::class.java) }
    private val userManager by lazy { context.getSystemService(UserManager::class.java) }
    private val parser = CommandParser()
    private val dispatcher by lazy { CommandDispatcher(context) }

    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var awaitingConfirm: VoiceCommand? = null

    private lateinit var statusLabel: TextView
    private lateinit var transcriptLabel: TextView

    override fun onCreate() {
        super.onCreate()
        tts = TextToSpeech(context) { code ->
            if (code == TextToSpeech.SUCCESS) {
                tts?.language = Locale.getDefault()
                tts?.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                ttsReady = true
            }
        }
    }

    override fun onCreateContentView(): View {
        val container = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.BOTTOM
            setPadding(40, 32, 40, 56)
        }
        statusLabel = TextView(context).apply { text = "Listening..." }
        transcriptLabel = TextView(context).apply { text = "Say a voice command" }
        val closeBtn = Button(context).apply {
            text = "Cancel"
            setOnClickListener { finish() }
        }
        container.addView(statusLabel)
        container.addView(transcriptLabel)
        container.addView(closeBtn)
        return container
    }

    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        awaitingConfirm = null

        if (!userManager.isUserUnlocked) {
            speakAndClose("Unlock your phone once after restart before using voice commands.")
            return
        }
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED
        ) {
            speakAndClose("Microphone permission is required in VoiceAssist settings.")
            return
        }
        startListening()
    }

    private fun startListening() {
        mainHandler.post {
            stopRecognizer()
            val sr = SpeechRecognizer.createSpeechRecognizer(context)
            recognizer = sr
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    statusLabel.text = if (awaitingConfirm != null) "Say Yes or No" else "Listening..."
                }
                override fun onBeginningOfSpeech() = Unit
                override fun onRmsChanged(rmsdB: Float) = Unit
                override fun onBufferReceived(buffer: ByteArray?) = Unit
                override fun onEndOfSpeech() { statusLabel.text = "Processing..." }
                override fun onPartialResults(partial: Bundle?) {
                    partial?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()?.let { transcriptLabel.text = it }
                }
                override fun onResults(results: Bundle?) {
                    val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()?.trim().orEmpty()
                    if (text.isBlank()) speakAndClose("I did not catch that.")
                    else handleTranscript(text)
                }
                override fun onError(error: Int) { speakAndClose("Speech recognition could not hear a command.") }
                override fun onEvent(eventType: Int, params: Bundle?) = Unit
            })
            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            }
            sr.startListening(intent)
        }
    }

    private fun handleTranscript(text: String) {
        transcriptLabel.text = text
        val parsed = parser.parse(text)
        val pending = awaitingConfirm
        if (pending != null) {
            awaitingConfirm = null
            if (parsed is VoiceCommand.ConfirmAction) runCommand(pending, confirmed = true)
            else speakAndClose("Cancelled.")
            return
        }
        runCommand(parsed, confirmed = false)
    }

    private fun runCommand(command: VoiceCommand, confirmed: Boolean) {
        val prefs = context.getSharedPreferences("assistant_prefs", Context.MODE_PRIVATE)
        val execCtx = ExecutionContext(
            isDeviceLocked = keyguard.isDeviceLocked,
            allowLockedCalls = prefs.getBoolean("allow_locked_calls", true),
            allowLockedSms = prefs.getBoolean("allow_locked_sms", false),
            isConfirmed = confirmed
        )
        scope.launch {
            val result = withContext(Dispatchers.IO) { dispatcher.dispatch(command, execCtx) }
            when (result) {
                is ActionResult.Success -> speakAndClose(result.spoken)
                is ActionResult.LaunchActivity -> speak(result.spoken) {
                    startAssistantActivity(result.intent)
                    finish()
                }
                is ActionResult.NeedsConfirmation -> {
                    awaitingConfirm = result.command
                    speak(result.prompt) { startListening() }
                }
                is ActionResult.Failure -> speakAndClose(result.spoken)
            }
        }
    }

    private fun speak(message: String, onDone: () -> Unit) {
        val engine = tts
        if (!ttsReady || engine == null) {
            mainHandler.postDelayed(onDone, 500)
            return
        }
        val id = UUID.randomUUID().toString()
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) = Unit
            override fun onDone(utteranceId: String?) { if (utteranceId == id) mainHandler.post(onDone) }
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) { if (utteranceId == id) mainHandler.post(onDone) }
        })
        engine.speak(message, TextToSpeech.QUEUE_FLUSH, null, id)
    }

    private fun speakAndClose(msg: String) = speak(msg) { finish() }

    private fun stopRecognizer() {
        recognizer?.apply { stopListening(); cancel(); destroy() }
        recognizer = null
    }

    override fun onHide() { stopRecognizer(); tts?.stop() }

    override fun onDestroy() {
        stopRecognizer()
        tts?.shutdown()
        scope.cancel()
        super.onDestroy()
    }
}`,
  },
];

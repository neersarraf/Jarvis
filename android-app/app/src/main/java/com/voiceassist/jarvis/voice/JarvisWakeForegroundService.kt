package com.voiceassist.jarvis.voice

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.voiceassist.jarvis.R
import com.voiceassist.jarvis.ui.SetupActivity
import java.util.Locale

/**
 * Foreground microphone service keeping "Hey Jarvis" active in background with an explicit,
 * user-controllable notification (Android 14+ FOREGROUND_SERVICE_MICROPHONE compliant).
 */
class JarvisWakeForegroundService : Service() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private lateinit var profileManager: VoiceProfileManager
    private var recognizer: SpeechRecognizer? = null
    private var isActive = false

    override fun onCreate() {
        super.onCreate()
        profileManager = VoiceProfileManager(this)
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasMic) {
            stopSelf()
            return START_NOT_STICKY
        }

        val notification = buildForegroundNotification()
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
        scheduleWakeListen(delayMs = 250L)
        return START_STICKY
    }

    private fun scheduleWakeListen(delayMs: Long) {
        if (!isActive) return
        mainHandler.removeCallbacksAndMessages(null)
        mainHandler.postDelayed({ startWakeRecognizer() }, delayMs)
    }

    private fun startWakeRecognizer() {
        if (!isActive || !SpeechRecognizer.isRecognitionAvailable(this)) return

        runCatching {
            recognizer?.destroy()
            val sr = SpeechRecognizer.createSpeechRecognizer(this)
            recognizer = sr

            val localeTag = profileManager.load().speechLocaleTag
            val listenIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            }

            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}

                override fun onError(error: Int) {
                    if (isActive) {
                        scheduleWakeListen(delayMs = 900L)
                    }
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        .orEmpty()
                    if (containsWakePhrase(partial)) {
                        triggerAssistantActivity(partial)
                    }
                }

                override fun onResults(results: Bundle?) {
                    val spoken = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        .orEmpty()
                    if (containsWakePhrase(spoken)) {
                        triggerAssistantActivity(spoken)
                    } else if (isActive) {
                        scheduleWakeListen(delayMs = 450L)
                    }
                }
            })

            sr.startListening(listenIntent)
        }.onFailure {
            if (isActive) scheduleWakeListen(delayMs = 1500L)
        }
    }

    private fun containsWakePhrase(text: String): Boolean {
        val lower = text.lowercase(Locale.ROOT)
        val assistant = profileManager.assistantDisplayName().lowercase(Locale.ROOT)
        return lower.contains("jarvis") || lower.contains("friday") || lower.contains(assistant)
    }

    private fun triggerAssistantActivity(spoken: String) {
        runCatching { recognizer?.stopListening() }
        profileManager.playCue(SoundCue.WAKE)
        val launch = Intent(this, SetupActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra(EXTRA_WAKE_UTTERANCE, spoken.ifBlank { "Hey Jarvis" })
        }
        runCatching { startActivity(launch) }
        if (isActive) {
            scheduleWakeListen(delayMs = 4500L)
        }
    }

    private fun buildForegroundNotification(): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, SetupActivity::class.java),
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
            .setContentText("Say \"Hey $assistantName\" anytime — tap to open")
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(0, "Stop Wake", stopIntent)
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
        mainHandler.removeCallbacksAndMessages(null)
        runCatching { recognizer?.destroy() }
        recognizer = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val CHANNEL_ID = "jarvis_wake_service_channel"
        const val NOTIFICATION_ID = 4101
        const val ACTION_STOP = "com.voiceassist.jarvis.ACTION_STOP_WAKE"
        const val EXTRA_WAKE_UTTERANCE = "extra_wake_utterance"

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
    }
}

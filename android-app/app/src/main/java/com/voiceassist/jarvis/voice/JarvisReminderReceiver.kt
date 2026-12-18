package com.voiceassist.jarvis.voice

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import com.voiceassist.jarvis.engine.PersonalAssistantVault
import com.voiceassist.jarvis.ui.SetupActivity

/**
 * Exact-Time Speaking Reminder receiver triggered by Android AlarmManager.
 * Posts a high-priority alert notification AND speaks the reminder aloud via TTS!
 */
class JarvisReminderReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_SPEAKING_REMINDER) return
        val reminderId = intent.getStringExtra(EXTRA_REMINDER_ID).orEmpty()
        val title = intent.getStringExtra(EXTRA_REMINDER_TITLE).orEmpty().ifBlank { "Scheduled Reminder" }

        val vault = PersonalAssistantVault(context.applicationContext)
        if (reminderId.isNotBlank()) {
            vault.markReminderTriggered(reminderId)
        }

        val profileManager = VoiceProfileManager(context.applicationContext)
        val spokenLine = profileManager.formatReply("Yaad dilane ka time ho gaya: $title")
        profileManager.playCue(SoundCue.WAKE)
        postReminderNotification(context.applicationContext, title, spokenLine)

        val pendingResult = goAsync()
        val mainHandler = Handler(Looper.getMainLooper())
        var ttsRef: TextToSpeech? = null
        var finished = false

        fun finishSafe() {
            if (finished) return
            finished = true
            runCatching { ttsRef?.stop() }
            runCatching { ttsRef?.shutdown() }
            ttsRef = null
            runCatching { pendingResult.finish() }
        }

        // Safety timeout so BroadcastReceiver never leaks past 8 seconds
        mainHandler.postDelayed({ finishSafe() }, 8000L)

        ttsRef = TextToSpeech(context.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val engine = ttsRef ?: return@TextToSpeech
                profileManager.applyToTts(engine)
                engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        mainHandler.post { finishSafe() }
                    }
                    override fun onError(utteranceId: String?) {
                        mainHandler.post { finishSafe() }
                    }
                })
                engine.speak(spokenLine, TextToSpeech.QUEUE_FLUSH, null, "jarvis_rem_$reminderId")
            } else {
                finishSafe()
            }
        }
    }

    private fun postReminderNotification(context: Context, title: String, body: String) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Jarvis Speaking Reminders",
                NotificationManager.IMPORTANCE_HIGH
            )
            nm.createNotificationChannel(ch)
        }
        val openPi = PendingIntent.getActivity(
            context,
            title.hashCode(),
            Intent(context, SetupActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("Jarvis Reminder · $title")
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openPi)
            .build()
        nm.notify(title.hashCode(), notif)
    }

    companion object {
        const val ACTION_SPEAKING_REMINDER = "com.voiceassist.jarvis.ACTION_SPEAKING_REMINDER"
        const val EXTRA_REMINDER_ID = "extra_reminder_id"
        const val EXTRA_REMINDER_TITLE = "extra_reminder_title"
        private const val CHANNEL_ID = "jarvis_speaking_reminders"
    }
}

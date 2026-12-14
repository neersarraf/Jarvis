package com.voiceassist.jarvis.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import com.voiceassist.jarvis.notifications.AssistantNotificationListenerService

class AssistantVoiceInteractionService : VoiceInteractionService() {
    override fun onReady() {
        super.onReady()
    }
}

class AssistantSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession {
        return AssistantSession(this)
    }
}

class AssistantSession(context: Context) : VoiceInteractionSession(context), TextToSpeech.OnInitListener {

    private val profileManager = VoiceProfileManager(context)
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeech: String? = null

    override fun onCreate() {
        super.onCreate()
        tts = TextToSpeech(context, this)
    }

    override fun onInit(status: Int) {
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) {
            tts?.let { profileManager.applyToTts(it) }
            pendingSpeech?.let {
                speakOut(it)
                pendingSpeech = null
            }
        }
    }

    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        profileManager.playCue(SoundCue.WAKE)
        val unread = AssistantNotificationListenerService.getUnreadMessages()
        val summary = if (unread.isEmpty()) {
            "I am listening. No unread messages right now."
        } else {
            val latest = unread.first()
            "You have ${unread.size} unread notifications. Latest is from ${latest.sender} on ${latest.appLabel}: ${latest.body}"
        }
        speakOut(profileManager.formatReply(summary))
    }

    private fun speakOut(text: String) {
        val engine = tts
        if (ttsReady && engine != null) {
            profileManager.applyToTts(engine)
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jarvis_session_reply")
        } else {
            pendingSpeech = text
        }
    }

    override fun onDestroy() {
        tts?.stop()
        tts?.shutdown()
        tts = null
        super.onDestroy()
    }
}

class AssistantRecognitionService : RecognitionService() {

    override fun onStartListening(recognizerIntent: Intent, listener: Callback) {
        runCatching {
            listener.readyForSpeech(Bundle())
            listener.endOfSpeech()
            val results = Bundle().apply {
                putStringArrayList(
                    SpeechRecognizer.RESULTS_RECOGNITION,
                    arrayListOf("read my unread messages")
                )
            }
            listener.results(results)
        }
    }

    override fun onCancel(listener: Callback) {
        // No active hardware stream to release in stub recognition delegate
    }

    override fun onStopListening(listener: Callback) {
        runCatching { listener.endOfSpeech() }
    }
}

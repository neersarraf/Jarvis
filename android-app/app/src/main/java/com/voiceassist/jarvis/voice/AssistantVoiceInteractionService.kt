package com.voiceassist.jarvis.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener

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

/**
 * System-level Default Assistant overlay session (triggered by holding Power/Home button
 * from ANY app or lock screen): speaks "Yes Boss, bataiye", opens system mic, executes the
 * command via JarvisCommandEngine, and speaks the reply hands-free.
 */
class AssistantSession(context: Context) : VoiceInteractionSession(context), TextToSpeech.OnInitListener {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val profileManager = VoiceProfileManager(context)
    private val commandEngine = com.voiceassist.jarvis.engine.JarvisCommandEngine(context, profileManager)

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeech: Pair<String, Boolean>? = null
    private var recognizer: SpeechRecognizer? = null

    override fun onCreate() {
        super.onCreate()
        tts = TextToSpeech(context, this)
    }

    override fun onInit(status: Int) {
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) {
            tts?.let { engine ->
                profileManager.applyToTts(engine)
                engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onError(utteranceId: String?) {
                        if (utteranceId == UTT_LISTEN) {
                            mainHandler.post { openCommandMic() }
                        }
                    }
                    override fun onDone(utteranceId: String?) {
                        if (utteranceId == UTT_LISTEN) {
                            mainHandler.post { openCommandMic() }
                        }
                    }
                })
            }
            pendingSpeech?.let { (text, listenAfter) ->
                speakOut(text, listenAfter)
                pendingSpeech = null
            }
        }
    }

    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        JarvisWakeForegroundService.pauseForForegroundUi(context)
        profileManager.playCue(SoundCue.WAKE)
        val ack = profileManager.load().greetingPrefix.ifBlank { "Yes Boss" }
        speakOut("$ack, bataiye", listenAfter = true)
    }

    private fun openCommandMic() {
        runCatching {
            recognizer?.destroy()
            val comp = JarvisWakeForegroundService.resolveSystemRecognizerComponent(context)
            val sr = if (comp != null) {
                SpeechRecognizer.createSpeechRecognizer(context, comp)
            } else {
                SpeechRecognizer.createSpeechRecognizer(context)
            }
            recognizer = sr

            val localeTag = profileManager.load().speechLocaleTag
            val listenIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, localeTag)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            }

            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    profileManager.playCue(SoundCue.WAKE)
                }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
                override fun onPartialResults(partialResults: Bundle?) {}

                override fun onError(error: Int) {
                    profileManager.playCue(SoundCue.ERROR)
                    speakOut("Awaaz clear nahi aayi, dobara try karein.", listenAfter = false)
                }

                override fun onResults(results: Bundle?) {
                    val spoken = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    if (spoken.isBlank()) {
                        finish()
                        return
                    }
                    val result = commandEngine.execute(spoken)
                    profileManager.playCue(if (result.success) SoundCue.CONFIRM else SoundCue.ERROR)
                    speakOut(result.spokenText, listenAfter = result.autoListenFollowUp)
                }
            })
            sr.startListening(listenIntent)
        }.onFailure {
            speakOut("Microphone available nahi hai.", listenAfter = false)
        }
    }

    private fun speakOut(text: String, listenAfter: Boolean) {
        val engine = tts
        val id = if (listenAfter) UTT_LISTEN else UTT_DONE
        if (ttsReady && engine != null) {
            profileManager.applyToTts(engine)
            engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
        } else {
            pendingSpeech = text to listenAfter
        }
    }

    override fun onHide() {
        runCatching { recognizer?.destroy() }
        recognizer = null
        JarvisWakeForegroundService.resumeAfterForegroundUi(context)
        super.onHide()
    }

    override fun onDestroy() {
        mainHandler.removeCallbacksAndMessages(null)
        runCatching { recognizer?.destroy() }
        recognizer = null
        tts?.stop()
        tts?.shutdown()
        tts = null
        JarvisWakeForegroundService.resumeAfterForegroundUi(context)
        super.onDestroy()
    }

    companion object {
        private const val UTT_LISTEN = "jarvis_session_listen"
        private const val UTT_DONE = "jarvis_session_done"
    }
}

class AssistantRecognitionService : RecognitionService() {
    override fun onStartListening(recognizerIntent: Intent, listener: Callback) {
        // Real recognition is delegated to the device's system Google SpeechRecognitionService.
        runCatching { listener.error(SpeechRecognizer.ERROR_CLIENT) }
    }

    override fun onCancel(listener: Callback) {}

    override fun onStopListening(listener: Callback) {
        runCatching { listener.endOfSpeech() }
    }
}

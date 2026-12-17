package com.voiceassist.jarvis.voice

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.content.ContextCompat

/**
 * System Default Digital Assistant service:
 * Automatically starts the Hands-Free "Hey Jarvis" background wake service in onReady()
 * so the user NEVER needs to press the Power Key or even open the app to speak "Hey Jarvis"!
 */
class AssistantVoiceInteractionService : VoiceInteractionService() {
    override fun onReady() {
        super.onReady()
        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        val cfg = VoiceProfileManager(this).load()
        if (hasMic && cfg.wakeWordEnabled && !JarvisWakeForegroundService.isRunning) {
            runCatching { JarvisWakeForegroundService.start(this) }
        }
    }
}

class AssistantSessionService : VoiceInteractionSessionService() {
    override fun onNewSession(args: Bundle?): VoiceInteractionSession {
        return AssistantSession(this)
    }
}

/**
 * System-level Default Assistant session (if user ever triggers Power/Home button):
 * Uses ReliableSpeechRecognizerHelper with 280ms post-TTS echo clearance, multi-provider
 * failover, and partial-transcript rescue so it NEVER falsely fails with "Awaaz clear nahi aayi".
 */
class AssistantSession(context: Context) : VoiceInteractionSession(context), TextToSpeech.OnInitListener {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val profileManager = VoiceProfileManager(context)
    private val commandEngine = com.voiceassist.jarvis.engine.JarvisCommandEngine(context, profileManager)

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingSpeech: Pair<String, Boolean>? = null
    private var commandSession: ReliableSpeechRecognizerHelper.CommandSession? = null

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
                            mainHandler.postDelayed({ openCommandMic() }, 280L)
                        }
                    }
                    override fun onDone(utteranceId: String?) {
                        if (utteranceId == UTT_LISTEN) {
                            mainHandler.postDelayed({ openCommandMic() }, 280L)
                        } else if (utteranceId == UTT_DONE) {
                            mainHandler.postDelayed({ finish() }, 400L)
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
        val ack = profileManager.load().greetingPrefix.ifBlank { "Yes Boss" }
        speakOut("$ack, bataiye", listenAfter = true)
    }

    private fun openCommandMic() {
        commandSession?.cancel()
        val localeTag = profileManager.load().speechLocaleTag
        val session = ReliableSpeechRecognizerHelper.CommandSession(
            context = context,
            localeTag = localeTag,
            callback = object : ReliableSpeechRecognizerHelper.CommandCallback {
                override fun onResult(spoken: String) {
                    val result = commandEngine.execute(spoken)
                    profileManager.playCue(if (result.success) SoundCue.CONFIRM else SoundCue.ERROR)
                    speakOut(result.spokenText, listenAfter = result.autoListenFollowUp)
                }

                override fun onFailure(errorCode: Int, reason: String) {
                    speakOut("Koi command sunai nahi diya, jab zaroorat ho Hey Jarvis boliyega.", listenAfter = false)
                }
            }
        )
        commandSession = session
        session.start()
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
        mainHandler.removeCallbacksAndMessages(null)
        commandSession?.cancel()
        commandSession = null
        JarvisWakeForegroundService.resumeAfterForegroundUi(context)
        super.onHide()
    }

    override fun onDestroy() {
        mainHandler.removeCallbacksAndMessages(null)
        commandSession?.cancel()
        commandSession = null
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

/**
 * Delegates any system RecognitionService bind cleanly to the device's real Google/OEM
 * SpeechRecognizer instead of failing with ERROR_CLIENT.
 */
class AssistantRecognitionService : RecognitionService() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private var proxyRecognizer: SpeechRecognizer? = null

    override fun onStartListening(recognizerIntent: Intent, listener: Callback) {
        mainHandler.post {
            runCatching { proxyRecognizer?.destroy() }
            val providers = ReliableSpeechRecognizerHelper.resolveProviders(this)
            val external = providers.firstOrNull { !it.useOnDeviceApi && it.component != null }
                ?: providers.firstOrNull { it.useOnDeviceApi }

            val sr = external?.let { ReliableSpeechRecognizerHelper.createRecognizer(this, it) }
            if (sr == null) {
                runCatching { listener.error(SpeechRecognizer.ERROR_CLIENT) }
                return@post
            }
            proxyRecognizer = sr
            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    runCatching { listener.readyForSpeech(params ?: Bundle()) }
                }
                override fun onBeginningOfSpeech() {
                    runCatching { listener.beginningOfSpeech() }
                }
                override fun onRmsChanged(rmsdB: Float) {
                    runCatching { listener.rmsChanged(rmsdB) }
                }
                override fun onBufferReceived(buffer: ByteArray?) {
                    if (buffer != null) runCatching { listener.bufferReceived(buffer) }
                }
                override fun onEndOfSpeech() {
                    runCatching { listener.endOfSpeech() }
                }
                override fun onError(error: Int) {
                    runCatching { listener.error(error) }
                }
                override fun onResults(results: Bundle?) {
                    runCatching { listener.results(results ?: Bundle()) }
                }
                override fun onPartialResults(partialResults: Bundle?) {
                    runCatching { listener.partialResults(partialResults ?: Bundle()) }
                }
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
            runCatching { sr.startListening(recognizerIntent) }
                .onFailure { runCatching { listener.error(SpeechRecognizer.ERROR_CLIENT) } }
        }
    }

    override fun onCancel(listener: Callback) {
        mainHandler.post {
            runCatching { proxyRecognizer?.cancel() }
            runCatching { proxyRecognizer?.destroy() }
            proxyRecognizer = null
        }
    }

    override fun onStopListening(listener: Callback) {
        mainHandler.post {
            runCatching { proxyRecognizer?.stopListening() }
        }
    }

    override fun onDestroy() {
        runCatching { proxyRecognizer?.destroy() }
        proxyRecognizer = null
        super.onDestroy()
    }
}

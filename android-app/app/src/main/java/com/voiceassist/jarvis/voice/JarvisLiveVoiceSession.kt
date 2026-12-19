package com.voiceassist.jarvis.voice

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.util.Base64
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread
import kotlin.math.sqrt

/**
 * Full-Duplex Real-Time Gemini 4 Live Voice Call & Speech-to-Speech Interpreter for Android!
 *
 * - Mode 1 (/api/live-voice): Full-duplex AI voice call with mid-call live Google Search,
 *   phone tool execution, instant barge-in interruption, and speakerphone routing.
 * - Mode 2 (/api/live-translate): Real-time speech-to-speech translator across 70+ languages
 *   with Gemini 4 Live Translate voice mirroring!
 * - Streams 16kHz Mono PCM16 mic audio with AudioSource failover + silent-mic recovery +
 *   hardware AEC/NS/AGC, and plays 24kHz PCM16 audio on a dedicated non-blocking playback thread.
 */
class JarvisLiveVoiceSession(private val context: Context) {

    interface Callback {
        fun onConnected(voiceName: String) {}
        fun onStatus(text: String) {}
        fun onInputTranscript(text: String) {}
        fun onOutputTranscript(text: String) {}
        fun onMicLevel(level01: Float) {}
        fun onToolCall(name: String, args: JSONObject) {}
        fun onLiveSearchResult(query: String, answer: String, sourceCount: Int) {}
        fun onError(message: String) {}
        fun onClosed() {}
    }

    private val client = OkHttpClient.Builder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private val active = AtomicBoolean(false)
    private val muted = AtomicBoolean(false)
    @Volatile private var currentMode: String = "call"

    private var webSocket: WebSocket? = null
    private var audioRecord: AudioRecord? = null
    private var audioTrack: AudioTrack? = null
    private var noiseSuppressor: NoiseSuppressor? = null
    private var echoCanceler: AcousticEchoCanceler? = null
    private var gainControl: AutomaticGainControl? = null
    private var micThread: Thread? = null
    private var playbackThread: Thread? = null
    private val playbackQueue = LinkedBlockingQueue<ByteArray>(160)

    private var audioRoutingConfigured = false
    private var previousAudioMode: Int = AudioManager.MODE_NORMAL
    private var previousSpeakerphoneOn: Boolean = false

    fun isActive(): Boolean = active.get()

    fun isTranslateMode(): Boolean = active.get() && currentMode == "translate"

    fun setMuted(isMuted: Boolean) {
        muted.set(isMuted)
    }

    fun start(
        baseUrl: String,
        assistantName: String,
        gender: VoiceGender,
        locale: String,
        greetingPrefix: String,
        persona: String,
        memoriesSummary: String,
        proactiveMode: Boolean = false,
        callback: Callback
    ) {
        stop()
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (!cleanBase.startsWith("https://")) {
            callback.onError("Valid HTTPS cloud URL required for Live Voice Call.")
            return
        }
        val wsUrl = cleanBase.replaceFirst("https://", "wss://") + "/api/live-voice"
        currentMode = "call"
        active.set(true)
        muted.set(false)
        callback.onStatus("Connecting to Gemini 4 Live Call...")

        val voiceName = if (gender == VoiceGender.FEMALE) "Kore" else "Charon"
        val startPayload = JSONObject().apply {
            put("type", "start")
            put("assistantName", assistantName)
            put("gender", gender.id)
            put("voiceName", voiceName)
            put("locale", locale)
            put("greetingPrefix", greetingPrefix)
            put("persona", persona)
            put("thinkingLevel", "minimal")
            put("proactiveMode", proactiveMode)
            put("memoriesSummary", memoriesSummary)
        }
        openLiveSocket(wsUrl, startPayload, voiceName, callback)
    }

    fun startLiveTranslate(
        baseUrl: String,
        targetLanguageCode: String,
        mirrorVoice: Boolean = true,
        callback: Callback
    ) {
        stop()
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (!cleanBase.startsWith("https://")) {
            callback.onError("Valid HTTPS cloud URL required for Live Translate.")
            return
        }
        val wsUrl = cleanBase.replaceFirst("https://", "wss://") + "/api/live-translate"
        currentMode = "translate"
        active.set(true)
        muted.set(false)
        callback.onStatus("Connecting to Gemini 4 Live Interpreter ($targetLanguageCode)...")

        val startPayload = JSONObject().apply {
            put("type", "start")
            put("targetLanguageCode", targetLanguageCode)
            put("mirrorVoice", mirrorVoice)
        }
        val label = if (mirrorVoice) "Mirror -> $targetLanguageCode" else "Voice -> $targetLanguageCode"
        openLiveSocket(wsUrl, startPayload, label, callback)
    }

    private fun openLiveSocket(
        wsUrl: String,
        startPayload: JSONObject,
        defaultVoiceLabel: String,
        callback: Callback
    ) {
        val request = Request.Builder().url(wsUrl).build()

        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                if (!active.get()) {
                    ws.close(1000, "Stopped")
                    return
                }
                ws.send(startPayload.toString())
            }

            override fun onMessage(ws: WebSocket, text: String) {
                if (!active.get()) return
                val json = runCatching { JSONObject(text) }.getOrNull() ?: return
                when (json.optString("type")) {
                    "ready" -> {
                        val activeVoice = json.optString("voiceName")
                            .ifBlank { json.optString("targetLanguageCode") }
                            .ifBlank { defaultVoiceLabel }
                        configureSpeakerphoneForLiveCall()
                        initAudioTrack()
                        startMicCaptureLoop(ws, callback)
                        callback.onConnected(activeVoice)
                    }
                    "audio" -> {
                        val b64 = json.optString("data")
                        if (b64.isNotBlank()) {
                            enqueuePcm24k(b64)
                        }
                    }
                    "interrupted" -> {
                        flushAudioTrack()
                        callback.onStatus("Listening (barge-in)...")
                    }
                    "input_transcript" -> {
                        val t = json.optString("text").trim()
                        if (t.isNotBlank()) callback.onInputTranscript(t)
                    }
                    "output_transcript" -> {
                        val t = json.optString("text").trim()
                        if (t.isNotBlank()) callback.onOutputTranscript(t)
                    }
                    "tool_call" -> {
                        val name = json.optString("name").trim()
                        val args = json.optJSONObject("args") ?: JSONObject()
                        if (name.isNotBlank()) {
                            callback.onToolCall(name, args)
                        }
                    }
                    "live_search_result" -> {
                        val query = json.optString("query").trim()
                        val answer = json.optString("answer").trim()
                        val sourcesLen = json.optJSONArray("sources")?.length() ?: 0
                        if (query.isNotBlank() || answer.isNotBlank()) {
                            callback.onLiveSearchResult(query, answer, sourcesLen)
                        }
                    }
                    "error" -> {
                        val msg = json.optString("message", "Live voice call error.")
                        callback.onError(msg)
                        stop()
                    }
                    "closed" -> {
                        stop()
                        callback.onClosed()
                    }
                }
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                if (active.get()) {
                    val codeHint = response?.code?.let { " (HTTP $it)" }.orEmpty()
                    callback.onError((t.localizedMessage ?: "Live voice connection lost.") + codeHint)
                    stop()
                    callback.onClosed()
                }
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (active.getAndSet(false)) {
                    releaseAudioResources()
                    callback.onClosed()
                }
            }
        })
    }

    @Suppress("DEPRECATION")
    private fun configureSpeakerphoneForLiveCall() {
        runCatching {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (!audioRoutingConfigured) {
                previousAudioMode = am.mode
                previousSpeakerphoneOn = am.isSpeakerphoneOn
                audioRoutingConfigured = true
            }
            am.mode = AudioManager.MODE_IN_COMMUNICATION
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val devices = am.availableCommunicationDevices
                val headset = devices.firstOrNull {
                    it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                        it.type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                        it.type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                        it.type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                        it.type == AudioDeviceInfo.TYPE_USB_HEADSET
                }
                val speaker = devices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
                val chosen = headset ?: speaker
                if (chosen != null) {
                    am.setCommunicationDevice(chosen)
                }
            } else {
                am.isSpeakerphoneOn = !am.isWiredHeadsetOn && !am.isBluetoothScoOn
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun restoreAudioRouting() {
        if (!audioRoutingConfigured) return
        audioRoutingConfigured = false
        runCatching {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                am.clearCommunicationDevice()
            } else {
                am.isSpeakerphoneOn = previousSpeakerphoneOn
            }
            am.mode = previousAudioMode
        }
    }

    private fun initAudioTrack() {
        val sampleRate = 24000
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(4800)

        playbackQueue.clear()

        runCatching {
            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(minBuf * 3)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
            track.play()
            audioTrack = track
        }

        playbackThread = thread(name = "JarvisLivePlaybackLoop", isDaemon = true) {
            while (active.get()) {
                val chunk = runCatching { playbackQueue.poll(120, TimeUnit.MILLISECONDS) }.getOrNull() ?: continue
                val track = audioTrack ?: continue
                runCatching {
                    if (track.playState != AudioTrack.PLAYSTATE_PLAYING) {
                        track.play()
                    }
                    track.write(chunk, 0, chunk.size)
                }
            }
        }
    }

    private fun enqueuePcm24k(base64Pcm: String) {
        if (!active.get()) return
        runCatching {
            val bytes = Base64.decode(base64Pcm, Base64.DEFAULT)
            if (bytes.isNotEmpty()) {
                if (!playbackQueue.offer(bytes)) {
                    playbackQueue.poll()
                    playbackQueue.offer(bytes)
                }
            }
        }
    }

    private fun flushAudioTrack() {
        playbackQueue.clear()
        val track = audioTrack ?: return
        runCatching {
            track.pause()
            track.flush()
            track.play()
        }
    }

    @SuppressLint("MissingPermission")
    private fun openMicAudioRecord(sampleRate: Int, bufferBytes: Int, preferredSource: Int? = null): Pair<AudioRecord, Int>? {
        val orderedSources = buildList {
            if (preferredSource != null) add(preferredSource)
            add(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
            add(MediaRecorder.AudioSource.VOICE_RECOGNITION)
            add(MediaRecorder.AudioSource.MIC)
        }.distinct()

        for (source in orderedSources) {
            val candidate = runCatching {
                AudioRecord(
                    source,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    bufferBytes
                )
            }.getOrNull()
            if (candidate != null && candidate.state == AudioRecord.STATE_INITIALIZED) {
                return candidate to source
            }
            runCatching { candidate?.release() }
        }
        return null
    }

    private fun attachAudioEffects(sessionId: Int) {
        releaseAudioEffects()
        noiseSuppressor = runCatching {
            if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(sessionId) else null
        }.getOrNull()
        echoCanceler = runCatching {
            if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(sessionId) else null
        }.getOrNull()
        gainControl = runCatching {
            if (AutomaticGainControl.isAvailable()) AutomaticGainControl.create(sessionId) else null
        }.getOrNull()
    }

    private fun releaseAudioEffects() {
        runCatching { noiseSuppressor?.release() }
        noiseSuppressor = null
        runCatching { echoCanceler?.release() }
        echoCanceler = null
        runCatching { gainControl?.release() }
        gainControl = null
    }

    @SuppressLint("MissingPermission")
    private fun startMicCaptureLoop(ws: WebSocket, callback: Callback) {
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        val opened = openMicAudioRecord(sampleRate, minBuf * 2)
        if (opened == null) {
            callback.onError("Microphone initialize nahi ho paaya.")
            stop()
            return
        }

        var recorder = opened.first
        var activeSource = opened.second
        audioRecord = recorder
        attachAudioEffects(recorder.audioSessionId)

        micThread = thread(name = "JarvisLiveMicLoop", isDaemon = true) {
            val shortBuf = ShortArray(1600) // 100ms chunks at 16kHz
            val byteBuf = ByteBuffer.allocate(shortBuf.size * 2).order(ByteOrder.LITTLE_ENDIAN)
            var consecutiveZeroChunks = 0
            var switchedFallbackSource = false
            runCatching { recorder.startRecording() }

            while (active.get()) {
                val read = runCatching { recorder.read(shortBuf, 0, shortBuf.size) }.getOrDefault(-1)
                if (read <= 0) continue

                if (muted.get()) {
                    callback.onMicLevel(0f)
                    continue
                }

                var sumSq = 0.0
                var nonZero = false
                byteBuf.clear()
                for (i in 0 until read) {
                    val s = shortBuf[i]
                    if (s.toInt() != 0) nonZero = true
                    val norm = s.toDouble() / 32768.0
                    sumSq += norm * norm
                    byteBuf.putShort(s)
                }

                // Auto-recover from OEM Android bug where VOICE_COMMUNICATION streams exact zeros
                if (!nonZero && !switchedFallbackSource && activeSource == MediaRecorder.AudioSource.VOICE_COMMUNICATION) {
                    consecutiveZeroChunks++
                    if (consecutiveZeroChunks >= 12) {
                        switchedFallbackSource = true
                        runCatching { recorder.stop() }
                        runCatching { recorder.release() }
                        val fallback = openMicAudioRecord(sampleRate, minBuf * 2, MediaRecorder.AudioSource.VOICE_RECOGNITION)
                        if (fallback != null) {
                            recorder = fallback.first
                            activeSource = fallback.second
                            audioRecord = recorder
                            attachAudioEffects(recorder.audioSessionId)
                            runCatching { recorder.startRecording() }
                            consecutiveZeroChunks = 0
                            continue
                        }
                    }
                } else if (nonZero) {
                    consecutiveZeroChunks = 0
                }

                val rms = sqrt(sumSq / read).toFloat()
                callback.onMicLevel((rms * 8.5f).coerceIn(0.05f, 1f))

                val b64 = Base64.encodeToString(byteBuf.array(), 0, read * 2, Base64.NO_WRAP)
                val payload = JSONObject().apply {
                    put("type", "audio")
                    put("data", b64)
                }
                ws.send(payload.toString())
            }
        }
    }

    fun stop() {
        active.set(false)
        runCatching {
            webSocket?.send(JSONObject().apply { put("type", "stop") }.toString())
            webSocket?.close(1000, "User ended call")
        }
        webSocket = null
        releaseAudioResources()
    }

    private fun releaseAudioResources() {
        playbackQueue.clear()
        runCatching { micThread?.interrupt() }
        micThread = null
        runCatching { playbackThread?.interrupt() }
        playbackThread = null
        runCatching { audioRecord?.stop() }
        runCatching { audioRecord?.release() }
        audioRecord = null
        releaseAudioEffects()
        runCatching { audioTrack?.stop() }
        runCatching { audioTrack?.release() }
        audioTrack = null
        restoreAudioRouting()
    }
}

package com.voiceassist.jarvis.voice

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.sqrt

/**
 * Studio-grade 16kHz Mono PCM Voice Activity Recorder with hardware NoiseSuppressor,
 * AcousticEchoCanceler, and AutomaticGainControl.
 *
 * Encodes captured speech directly to a clean 44-byte RIFF WAV base64 string for
 * Gemini Direct Multimodal Audio-to-Brain (/api/assistant/understand-audio), so
 * Jarvis hears whispers, heavy background noise, fast Hinglish, AND vocal emotion!
 */
class JarvisNeuralAudioRecorder {

    @Volatile
    private var stopRequested = false

    fun stopNow() {
        stopRequested = true
    }

    @SuppressLint("MissingPermission")
    suspend fun recordUtteranceWavBase64(
        maxDurationMs: Long = 9500L,
        silenceStopMs: Long = 1350L,
        onRmsLevel: (Float) -> Unit = {}
    ): String? = withContext(Dispatchers.IO) {
        stopRequested = false
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        val recorder = runCatching {
            AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                sampleRate,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                minBuf * 2
            )
        }.getOrNull() ?: return@withContext null

        if (recorder.state != AudioRecord.STATE_INITIALIZED) {
            runCatching { recorder.release() }
            return@withContext null
        }

        val sessionId = recorder.audioSessionId
        val ns = runCatching {
            if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(sessionId) else null
        }.getOrNull()
        val aec = runCatching {
            if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(sessionId) else null
        }.getOrNull()
        val agc = runCatching {
            if (AutomaticGainControl.isAvailable()) AutomaticGainControl.create(sessionId) else null
        }.getOrNull()

        val pcmOut = ByteArrayOutputStream(sampleRate * 4)
        val shortBuf = ShortArray(1024)
        var speechDetected = false
        var lastSpeechAtMs = System.currentTimeMillis()
        val startedAtMs = lastSpeechAtMs

        try {
            recorder.startRecording()
            while (isActive && !stopRequested) {
                val read = recorder.read(shortBuf, 0, shortBuf.size)
                if (read <= 0) continue

                var sumSq = 0.0
                for (i in 0 until read) {
                    val v = shortBuf[i].toDouble() / 32768.0
                    sumSq += v * v
                }
                val rms = sqrt(sumSq / read).toFloat()
                onRmsLevel((rms * 7.5f).coerceIn(0.05f, 1f))

                // Write little-endian PCM16 bytes
                val byteBuf = ByteBuffer.allocate(read * 2).order(ByteOrder.LITTLE_ENDIAN)
                for (i in 0 until read) {
                    byteBuf.putShort(shortBuf[i])
                }
                pcmOut.write(byteBuf.array())

                val now = System.currentTimeMillis()
                if (rms > 0.018f) {
                    speechDetected = true
                    lastSpeechAtMs = now
                }
                if (speechDetected && now - lastSpeechAtMs >= silenceStopMs) {
                    break
                }
                if (now - startedAtMs >= maxDurationMs) {
                    break
                }
            }
        } finally {
            runCatching { recorder.stop() }
            runCatching { recorder.release() }
            runCatching { ns?.release() }
            runCatching { aec?.release() }
            runCatching { agc?.release() }
        }

        val pcmBytes = pcmOut.toByteArray()
        if (pcmBytes.size < 3200 || !speechDetected) {
            return@withContext null
        }

        val wavBytes = wrapPcmAsWav(pcmBytes, sampleRate = sampleRate, channels = 1, bitsPerSample = 16)
        Base64.encodeToString(wavBytes, Base64.NO_WRAP)
    }

    private fun wrapPcmAsWav(
        pcm: ByteArray,
        sampleRate: Int,
        channels: Int,
        bitsPerSample: Int
    ): ByteArray {
        val byteRate = sampleRate * channels * bitsPerSample / 8
        val blockAlign = channels * bitsPerSample / 8
        val dataSize = pcm.size
        val chunkSize = 36 + dataSize
        val out = ByteBuffer.allocate(44 + dataSize).order(ByteOrder.LITTLE_ENDIAN)
        out.put("RIFF".toByteArray(Charsets.US_ASCII))
        out.putInt(chunkSize)
        out.put("WAVE".toByteArray(Charsets.US_ASCII))
        out.put("fmt ".toByteArray(Charsets.US_ASCII))
        out.putInt(16)
        out.putShort(1) // PCM
        out.putShort(channels.toShort())
        out.putInt(sampleRate)
        out.putInt(byteRate)
        out.putShort(blockAlign.toShort())
        out.putShort(bitsPerSample.toShort())
        out.put("data".toByteArray(Charsets.US_ASCII))
        out.putInt(dataSize)
        out.put(pcm)
        return out.array()
    }
}

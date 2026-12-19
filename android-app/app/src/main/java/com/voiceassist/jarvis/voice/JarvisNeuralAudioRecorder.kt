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
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Studio-grade 16kHz Mono PCM Voice Activity Recorder with automatic AudioSource failover,
 * 350ms pre-roll buffer, adaptive noise-floor VAD, hardware NoiseSuppressor/AEC/AGC,
 * and automatic software gain normalization for quiet Android microphones.
 *
 * Encodes captured speech directly to a clean 44-byte RIFF WAV base64 string for
 * Gemini Direct Multimodal Audio-to-Brain (/api/assistant/understand-audio).
 */
class JarvisNeuralAudioRecorder {

    @Volatile
    private var stopRequested = false

    @Volatile
    private var activeRecord: AudioRecord? = null

    fun stopNow() {
        stopRequested = true
        val rec = activeRecord
        activeRecord = null
        runCatching { rec?.stop() }
    }

    @SuppressLint("MissingPermission")
    private fun openBestAudioRecord(sampleRate: Int, bufferBytes: Int): AudioRecord? {
        // VOICE_RECOGNITION routes to the primary bottom speech mic with clean gain on Xiaomi/Samsung/Vivo/Pixel.
        val sources = listOf(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            MediaRecorder.AudioSource.MIC,
            MediaRecorder.AudioSource.VOICE_COMMUNICATION
        )
        for (source in sources) {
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
                return candidate
            }
            runCatching { candidate?.release() }
        }
        return null
    }

    @SuppressLint("MissingPermission")
    suspend fun recordUtteranceWavBase64(
        maxDurationMs: Long = 10000L,
        silenceStopMs: Long = 1450L,
        onRmsLevel: (Float) -> Unit = {}
    ): String? = withContext(Dispatchers.IO) {
        stopRequested = false
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(3200)

        val recorder = openBestAudioRecord(sampleRate, minBuf * 2) ?: return@withContext null
        activeRecord = recorder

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

        val pcmShorts = ArrayList<Short>(sampleRate * 5)
        val shortBuf = ShortArray(800) // 50ms chunks @ 16kHz
        val preRollSize = 5600 // 350ms pre-roll so start syllable is never clipped
        val preRoll = ShortArray(preRollSize)
        var preRollWrite = 0
        var preRollFilled = false

        var speechDetected = false
        var peakAbs = 0
        var noiseFloor = 0.004f
        var frameCount = 0
        var lastSpeechAtMs = System.currentTimeMillis()
        val startedAtMs = lastSpeechAtMs

        try {
            recorder.startRecording()
            while (isActive && !stopRequested) {
                val read = recorder.read(shortBuf, 0, shortBuf.size)
                if (read <= 0) {
                    if (stopRequested) break
                    continue
                }
                frameCount++

                var sumSq = 0.0
                for (i in 0 until read) {
                    val sample = shortBuf[i]
                    val a = abs(sample.toInt())
                    if (a > peakAbs) peakAbs = a
                    val v = sample.toDouble() / 32768.0
                    sumSq += v * v
                }
                val rms = sqrt(sumSq / read).toFloat()
                onRmsLevel((rms * 9.0f).coerceIn(0.05f, 1f))

                val now = System.currentTimeMillis()
                // Adaptive threshold: catches quiet voices & whispers on low-gain OEM mics
                val speechThreshold = (noiseFloor * 2.35f).coerceIn(0.006f, 0.042f)

                if (!speechDetected) {
                    // Calibrate ambient noise floor on early quiet frames
                    if (frameCount <= 6 || rms < speechThreshold) {
                        noiseFloor = noiseFloor * 0.88f + rms * 0.12f
                    }
                    if (rms > speechThreshold && frameCount >= 2) {
                        speechDetected = true
                        lastSpeechAtMs = now
                        // Flush 350ms pre-roll into output first
                        if (preRollFilled) {
                            for (i in preRollWrite until preRollSize) pcmShorts.add(preRoll[i])
                            for (i in 0 until preRollWrite) pcmShorts.add(preRoll[i])
                        } else {
                            for (i in 0 until preRollWrite) pcmShorts.add(preRoll[i])
                        }
                        for (i in 0 until read) pcmShorts.add(shortBuf[i])
                    } else {
                        for (i in 0 until read) {
                            preRoll[preRollWrite] = shortBuf[i]
                            preRollWrite = (preRollWrite + 1) % preRollSize
                            if (preRollWrite == 0) preRollFilled = true
                        }
                    }
                } else {
                    for (i in 0 until read) pcmShorts.add(shortBuf[i])
                    if (rms > speechThreshold * 0.72f) {
                        lastSpeechAtMs = now
                    }
                    if (now - lastSpeechAtMs >= silenceStopMs) {
                        break
                    }
                }

                if (now - startedAtMs >= maxDurationMs) {
                    break
                }
            }
        } finally {
            if (activeRecord === recorder) activeRecord = null
            runCatching { recorder.stop() }
            runCatching { recorder.release() }
            runCatching { ns?.release() }
            runCatching { aec?.release() }
            runCatching { agc?.release() }
        }

        // Fallback: if user tapped Stop manually after speaking softly, still rescue pre-roll audio if peak > 250
        if (!speechDetected && peakAbs > 260) {
            if (preRollFilled) {
                for (i in preRollWrite until preRollSize) pcmShorts.add(preRoll[i])
                for (i in 0 until preRollWrite) pcmShorts.add(preRoll[i])
            } else {
                for (i in 0 until preRollWrite) pcmShorts.add(preRoll[i])
            }
            speechDetected = pcmShorts.size >= 3200
        }

        if (pcmShorts.size < 2400 || !speechDetected) {
            return@withContext null
        }

        // Software Auto-Gain Normalization: boosts quiet/distant Android mics cleanly without clipping
        val gain = if (peakAbs in 1..16000) {
            (25000f / peakAbs.toFloat()).coerceIn(1f, 6.0f)
        } else {
            1f
        }

        val pcmOut = ByteArrayOutputStream(pcmShorts.size * 2)
        val byteBuf = ByteBuffer.allocate(pcmShorts.size * 2).order(ByteOrder.LITTLE_ENDIAN)
        for (i in 0 until pcmShorts.size) {
            val boosted = (pcmShorts[i] * gain).roundToInt().coerceIn(Short.MIN_VALUE.toInt(), Short.MAX_VALUE.toInt())
            byteBuf.putShort(boosted.toShort())
        }
        pcmOut.write(byteBuf.array())

        val wavBytes = wrapPcmAsWav(pcmOut.toByteArray(), sampleRate = sampleRate, channels = 1, bitsPerSample = 16)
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

package com.voiceassist.jarvis.voice

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.sqrt

/**
 * Silent, zero-beep offline 16kHz PCM ring-buffer wake-word & owner voice spotter.
 *
 * Uses adaptive noise-floor VAD (Voice Activity Detection) to isolate spoken phrases
 * (0.42s - 1.85s) and immediately runs SpeakerVoiceVerifier.verifyWakeAndSpeaker() on the
 * exact "Hey Jarvis" audio clip in <50ms. Automatically pauses while a phone call is active.
 */
class OfflineWakeSpotter(
    private val context: Context,
    private val verifier: SpeakerVoiceVerifier,
    private val profileManager: VoiceProfileManager
) {
    interface Listener {
        fun onAudioLevel(rms01: Float) {}
        fun onWakeVerified(speakerPct: Int, wakePct: Int)
        fun onSpeakerRejected(speakerPct: Int, wakePct: Int)
    }

    private var spotterJob: Job? = null
    @Volatile
    private var running = false

    fun isRunning(): Boolean = running

    fun start(scope: CoroutineScope, listener: Listener) {
        if (running) return
        val hasMic = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasMic) return

        running = true
        spotterJob = scope.launch(Dispatchers.IO) {
            runCaptureLoop(listener)
        }
    }

    fun stop() {
        running = false
        spotterJob?.cancel()
        spotterJob = null
    }

    private fun isPhoneCallActive(): Boolean {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
        return am.mode == AudioManager.MODE_IN_CALL ||
            am.mode == AudioManager.MODE_IN_COMMUNICATION ||
            am.mode == AudioManager.MODE_RINGTONE
    }

    @SuppressLint("MissingPermission")
    private suspend fun runCaptureLoop(listener: Listener) {
        val sampleRate = 16000
        val minBuf = AudioRecord.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBuf <= 0) {
            running = false
            return
        }

        val frameSamples = 400 // 25ms @ 16kHz
        val recordBufBytes = (minBuf * 2).coerceAtLeast(frameSamples * 8)

        while (running && currentCoroutineContext().isActive) {
            if (isPhoneCallActive()) {
                delay(700L)
                continue
            }

            var audioRecord: AudioRecord? = null
            try {
                val rec = AudioRecord(
                    MediaRecorder.AudioSource.VOICE_RECOGNITION,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    recordBufBytes
                )
                audioRecord = rec
                if (rec.state != AudioRecord.STATE_INITIALIZED) {
                    rec.release()
                    audioRecord = null
                    delay(1000L)
                    continue
                }

                rec.startRecording()
                val frame = ShortArray(frameSamples)

                // Accumulator for active utterance (max 2.1s = 33600 samples)
                val maxSpeechSamples = sampleRate * 21 / 10
                val speechBuf = ShortArray(maxSpeechSamples)
                var speechLen = 0
                var inSpeech = false
                var silentFrames = 0
                var noiseFloor = 380.0
                var lastTriggerMs = 0L

                while (running && currentCoroutineContext().isActive) {
                    if (isPhoneCallActive()) {
                        break // Release mic immediately for incoming/active phone call
                    }

                    val read = rec.read(frame, 0, frame.size)
                    if (read <= 0) {
                        delay(20L)
                        continue
                    }

                    var sumSq = 0.0
                    for (i in 0 until read) {
                        val s = frame[i].toDouble()
                        sumSq += s * s
                    }
                    val rms = sqrt(sumSq / read)
                    val rms01 = (rms / 7500.0).toFloat().coerceIn(0f, 1f)
                    listener.onAudioLevel(rms01)

                    val speechThreshold = (noiseFloor * 2.4).coerceIn(550.0, 3200.0)
                    if (!inSpeech) {
                        // Slowly track ambient noise floor when silent
                        noiseFloor = noiseFloor * 0.96 + rms * 0.04
                        if (rms > speechThreshold) {
                            inSpeech = true
                            speechLen = 0
                            silentFrames = 0
                            val copyCount = read.coerceAtMost(maxSpeechSamples)
                            System.arraycopy(frame, 0, speechBuf, 0, copyCount)
                            speechLen = copyCount
                        }
                    } else {
                        val remaining = maxSpeechSamples - speechLen
                        if (remaining > 0) {
                            val copyCount = read.coerceAtMost(remaining)
                            System.arraycopy(frame, 0, speechBuf, speechLen, copyCount)
                            speechLen += copyCount
                        }

                        if (rms < speechThreshold * 0.72) {
                            silentFrames++
                        } else {
                            silentFrames = 0
                        }

                        // End utterance after ~275ms silence (11 frames) or buffer full
                        val utteranceEnded = silentFrames >= 11 || speechLen >= maxSpeechSamples
                        if (utteranceEnded) {
                            inSpeech = false
                            val minSamples = sampleRate * 42 / 100 // 0.42s minimum ("Hey Jarvis")
                            val now = System.currentTimeMillis()
                            if (speechLen >= minSamples && (now - lastTriggerMs) > 1600L) {
                                val clip = speechBuf.copyOf(speechLen)
                                val cfg = profileManager.load()
                                val match = verifier.verifyWakeAndSpeaker(
                                    pcmSamples = clip,
                                    speakerThreshold = cfg.voiceMatchThreshold,
                                    wakeThreshold = SpeakerVoiceVerifier.DEFAULT_WAKE_THRESHOLD
                                )
                                val spPct = (match.speakerScore * 100f).toInt()
                                val wkPct = (match.wakeScore * 100f).toInt()
                                if (match.wakeMatched) {
                                    lastTriggerMs = now
                                    if (!cfg.ownerOnlyVoiceLock || match.speakerVerified) {
                                        listener.onWakeVerified(spPct, wkPct)
                                        // Stop loop cleanly so SpeechRecognizer can take mic for command!
                                        running = false
                                        break
                                    } else {
                                        listener.onSpeakerRejected(spPct, wkPct)
                                    }
                                }
                            }
                            speechLen = 0
                            silentFrames = 0
                        }
                    }
                }
            } catch (_: Throwable) {
                delay(800L)
            } finally {
                runCatching { audioRecord?.stop() }
                runCatching { audioRecord?.release() }
            }
        }
    }
}

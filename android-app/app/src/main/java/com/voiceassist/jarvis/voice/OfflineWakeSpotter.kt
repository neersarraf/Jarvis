package com.voiceassist.jarvis.voice

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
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
 * Key real-device upgrades:
 *  1) 250ms pre-roll ring buffer so the "Hey..." start syllable is NEVER clipped.
 *  2) Hardware NoiseSuppressor & AutomaticGainControl attached when supported by the device.
 *  3) Adaptive low-floor VAD (260..2400 RMS) + 375ms silence window so natural speech from 1-2m
 *     and brief pauses between "Hey" and "Jarvis" trigger reliably.
 *  4) Releases AudioRecord hardware SYNCHRONOUSLY BEFORE firing onWakeVerified() so Android's
 *     SpeechRecognizer gets immediate, conflict-free microphone access for the user's command.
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
    @Volatile
    private var activeRecord: AudioRecord? = null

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

    /**
     * Immediately stops active AudioRecord capture so the microphone is released in <15ms
     * (never leaves AudioRecord.read() blocking the mic for SpeechRecognizer!).
     */
    fun stop() {
        running = false
        val rec = activeRecord
        activeRecord = null
        runCatching { rec?.stop() }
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
    private fun openAudioRecord(sampleRate: Int, recordBufBytes: Int): AudioRecord? {
        val sources = listOf(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            MediaRecorder.AudioSource.MIC
        )
        for (source in sources) {
            val candidate = runCatching {
                AudioRecord(
                    source,
                    sampleRate,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    recordBufBytes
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

        // 250ms pre-roll ring buffer (10 frames) so the beginning of "Hey Jarvis" is never cut off
        val preRollFrames = 10
        val preRollSize = frameSamples * preRollFrames

        while (running && currentCoroutineContext().isActive) {
            if (isPhoneCallActive()) {
                delay(700L)
                continue
            }

            var audioRecord: AudioRecord? = null
            var ns: NoiseSuppressor? = null
            var agc: AutomaticGainControl? = null
            var verifiedTrigger: Pair<Int, Int>? = null

            try {
                val rec = openAudioRecord(sampleRate, recordBufBytes)
                if (rec == null) {
                    delay(900L)
                    continue
                }
                audioRecord = rec
                activeRecord = rec
                val sessionId = rec.audioSessionId
                ns = runCatching {
                    if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(sessionId) else null
                }.getOrNull()
                agc = runCatching {
                    if (AutomaticGainControl.isAvailable()) AutomaticGainControl.create(sessionId) else null
                }.getOrNull()
                rec.startRecording()

                val frame = ShortArray(frameSamples)
                val preRoll = ShortArray(preRollSize)
                var preRollWrite = 0
                var preRollFilled = false

                // Accumulator for active utterance (max 2.2s = 35200 samples)
                val maxSpeechSamples = sampleRate * 22 / 10
                val speechBuf = ShortArray(maxSpeechSamples)
                var speechLen = 0
                var inSpeech = false
                var silentFrames = 0
                var noiseFloor = 160.0
                var lastTriggerMs = 0L

                while (running && currentCoroutineContext().isActive) {
                    if (isPhoneCallActive()) {
                        break
                    }

                    val read = rec.read(frame, 0, frame.size)
                    if (read <= 0) {
                        if (!running) break
                        delay(20L)
                        continue
                    }

                    var sumSq = 0.0
                    for (i in 0 until read) {
                        val s = frame[i].toDouble()
                        sumSq += s * s
                    }
                    val rms = sqrt(sumSq / read)
                    val rms01 = (rms / 5500.0).toFloat().coerceIn(0f, 1f)
                    listener.onAudioLevel(rms01)

                    val speechThreshold = (noiseFloor * 2.25).coerceIn(260.0, 2400.0)
                    if (!inSpeech) {
                        noiseFloor = noiseFloor * 0.95 + rms * 0.05
                        if (rms > speechThreshold) {
                            inSpeech = true
                            speechLen = 0
                            silentFrames = 0

                            // Copy 250ms pre-roll audio first so "Hey..." onset is preserved intact
                            if (preRollFilled) {
                                val tailLen = preRollSize - preRollWrite
                                System.arraycopy(preRoll, preRollWrite, speechBuf, 0, tailLen)
                                System.arraycopy(preRoll, 0, speechBuf, tailLen, preRollWrite)
                                speechLen = preRollSize
                            } else if (preRollWrite > 0) {
                                System.arraycopy(preRoll, 0, speechBuf, 0, preRollWrite)
                                speechLen = preRollWrite
                            }

                            val copyCount = read.coerceAtMost(maxSpeechSamples - speechLen)
                            if (copyCount > 0) {
                                System.arraycopy(frame, 0, speechBuf, speechLen, copyCount)
                                speechLen += copyCount
                            }
                        } else {
                            // Append frame into circular pre-roll buffer
                            val firstPart = read.coerceAtMost(preRollSize - preRollWrite)
                            System.arraycopy(frame, 0, preRoll, preRollWrite, firstPart)
                            val secondPart = read - firstPart
                            if (secondPart > 0) {
                                System.arraycopy(frame, firstPart, preRoll, 0, secondPart)
                            }
                            preRollWrite = (preRollWrite + read) % preRollSize
                            if (preRollWrite == 0 || preRollFilled) preRollFilled = true
                        }
                    } else {
                        val remaining = maxSpeechSamples - speechLen
                        if (remaining > 0) {
                            val copyCount = read.coerceAtMost(remaining)
                            System.arraycopy(frame, 0, speechBuf, speechLen, copyCount)
                            speechLen += copyCount
                        }

                        if (rms < speechThreshold * 0.68) {
                            silentFrames++
                        } else {
                            silentFrames = 0
                        }

                        // End utterance cleanly after ~375ms silence (15 frames) so brief pause in "Hey ... Jarvis" isn't split
                        val utteranceEnded = silentFrames >= 15 || speechLen >= maxSpeechSamples
                        if (utteranceEnded) {
                            inSpeech = false
                            val minSamples = sampleRate * 38 / 100 // 0.38s minimum
                            val now = System.currentTimeMillis()
                            if (speechLen >= minSamples && (now - lastTriggerMs) > 1400L) {
                                val clip = speechBuf.copyOf(speechLen)
                                val cfg = profileManager.load()
                                val match = verifier.verifyWakeAndSpeaker(
                                    pcmSamples = clip,
                                    speakerThreshold = cfg.voiceMatchThreshold,
                                    wakeThreshold = SpeakerVoiceVerifier.DEFAULT_WAKE_THRESHOLD
                                )
                                val spPct = (match.speakerScore * 100f).toInt()
                                val wkPct = (match.wakeScore * 100f).toInt()
                                if (!match.noSpeechDetected && match.wakeMatched) {
                                    lastTriggerMs = now
                                    if (!cfg.ownerOnlyVoiceLock || match.speakerVerified) {
                                        verifiedTrigger = spPct to wkPct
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
                if (running) delay(700L)
            } finally {
                if (activeRecord === audioRecord) activeRecord = null
                runCatching { audioRecord?.stop() }
                runCatching { audioRecord?.release() }
                runCatching { ns?.release() }
                runCatching { agc?.release() }
            }

            // Fire onWakeVerified ONLY AFTER AudioRecord has been 100% stopped and released!
            verifiedTrigger?.let { (spPct, wkPct) ->
                listener.onWakeVerified(spPct, wkPct)
                return
            }
        }
    }
}

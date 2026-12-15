package com.voiceassist.jarvis.voice

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.abs

sealed class VoiceCaptureResult {
    data class Success(val pcmSamples: ShortArray, val peakLevel: Float) : VoiceCaptureResult()
    data class Error(val message: String) : VoiceCaptureResult()
}

class OwnerVoiceRecorder(private val context: Context) {

    @SuppressLint("MissingPermission")
    suspend fun recordSample(
        durationMs: Int = 2200,
        onProgress: (Int) -> Unit = {}
    ): VoiceCaptureResult = withContext(Dispatchers.IO) {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            return@withContext VoiceCaptureResult.Error(
                "Microphone permission required. Pehle Permissions tab se Mic allow karein."
            )
        }

        val sampleRate = 16000
        val channelConfig = AudioFormat.CHANNEL_IN_MONO
        val audioFormat = AudioFormat.ENCODING_PCM_16BIT
        val minBuf = AudioRecord.getMinBufferSize(sampleRate, channelConfig, audioFormat)
        if (minBuf <= 0) {
            return@withContext VoiceCaptureResult.Error("Audio hardware unavailable on this device.")
        }

        val totalSamples = (sampleRate * durationMs) / 1000
        val captured = ShortArray(totalSamples)
        var recorder: AudioRecord? = null

        try {
            recorder = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                sampleRate,
                channelConfig,
                audioFormat,
                minBuf * 2
            )
            if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                recorder.release()
                recorder = AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    sampleRate,
                    channelConfig,
                    audioFormat,
                    minBuf * 2
                )
            }
            if (recorder.state != AudioRecord.STATE_INITIALIZED) {
                return@withContext VoiceCaptureResult.Error("Could not start microphone recorder.")
            }

            recorder.startRecording()
            var offset = 0
            var peak = 0
            val chunk = ShortArray(1024)

            while (offset < totalSamples) {
                val toRead = (totalSamples - offset).coerceAtMost(chunk.size)
                val read = recorder.read(chunk, 0, toRead)
                if (read > 0) {
                    System.arraycopy(chunk, 0, captured, offset, read)
                    for (i in 0 until read) {
                        val amp = abs(chunk[i].toInt())
                        if (amp > peak) peak = amp
                    }
                    offset += read
                    val pct = ((offset * 100) / totalSamples).coerceIn(0, 100)
                    onProgress(pct)
                } else {
                    break
                }
            }

            val normalizedPeak = peak.toFloat() / Short.MAX_VALUE.toFloat()
            if (offset < sampleRate / 2 || normalizedPeak < 0.015f) {
                return@withContext VoiceCaptureResult.Error(
                    "Awaaz bahut dheemi thi. Phone ke paas bolkar dobara try karein."
                )
            }

            VoiceCaptureResult.Success(captured.copyOf(offset), normalizedPeak)
        } catch (ex: Exception) {
            VoiceCaptureResult.Error(ex.localizedMessage ?: "Voice recording failed.")
        } finally {
            runCatching {
                recorder?.stop()
                recorder?.release()
            }
        }
    }
}

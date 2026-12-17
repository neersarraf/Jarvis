package com.voiceassist.jarvis.voice

import android.content.Context
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.sqrt

data class VerificationResult(
    val verified: Boolean,
    val similarity: Float,
    val enrolledSamples: Int
)

data class WakeAndSpeakerMatch(
    val wakeMatched: Boolean,
    val speakerVerified: Boolean,
    val wakeScore: Float,
    val speakerScore: Float,
    val enrolledSamples: Int
)

/**
 * Unified Single-Pass Acoustic Wake-Phrase + Time-Invariant Owner Voiceprint Verifier.
 *
 * When the owner enrolls 3 samples of "Hey Jarvis", this verifier stores BOTH:
 *  1) A 13-dim time-invariant speaker timbre vector (10 Goertzel vocal-tract bands 120Hz-3400Hz,
 *     autocorrelation fundamental pitch 80-320Hz, spectral tilt, and voiced ZCR).
 *  2) A 24-bin normalized speech envelope template representing the cadence & syllable contour
 *     of "Hey Jarvis" after silence trimming.
 *
 * This allows OfflineWakeSpotter to verify BOTH the wake phrase AND the owner's voice directly
 * on the exact "Hey Jarvis" audio buffer in <50ms without asking the user to speak twice.
 */
class SpeakerVoiceVerifier(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun enrolledSampleCount(): Int = loadVectors(KEY_SAMPLES, FEATURE_DIM).size

    fun isEnrolled(): Boolean = enrolledSampleCount() >= REQUIRED_SAMPLES

    fun hasWakeTemplates(): Boolean = loadVectors(KEY_ENVELOPES, ENVELOPE_DIM).size >= REQUIRED_SAMPLES

    fun clearEnrollment() {
        prefs.edit()
            .remove(KEY_SAMPLES)
            .remove(KEY_ENVELOPES)
            .apply()
    }

    fun enrollSample(pcmSamples: ShortArray): Int {
        val voiceVector = extractVoiceprint(pcmSamples)
        val existingVoice = loadVectors(KEY_SAMPLES, FEATURE_DIM).toMutableList()
        if (existingVoice.size >= REQUIRED_SAMPLES) {
            existingVoice.removeAt(0)
        }
        existingVoice.add(voiceVector)
        saveVectors(KEY_SAMPLES, existingVoice)

        val envelope = extractSyllableEnvelope(pcmSamples)
        val existingEnv = loadVectors(KEY_ENVELOPES, ENVELOPE_DIM).toMutableList()
        if (existingEnv.size >= REQUIRED_SAMPLES) {
            existingEnv.removeAt(0)
        }
        existingEnv.add(envelope)
        saveVectors(KEY_ENVELOPES, existingEnv)

        return existingVoice.size
    }

    fun verify(pcmSamples: ShortArray, threshold: Float = DEFAULT_THRESHOLD): VerificationResult {
        val enrolled = loadVectors(KEY_SAMPLES, FEATURE_DIM)
        if (enrolled.size < REQUIRED_SAMPLES) {
            return VerificationResult(verified = false, similarity = 0f, enrolledSamples = enrolled.size)
        }
        val candidate = extractVoiceprint(pcmSamples)
        val centroid = computeCentroid(enrolled, FEATURE_DIM)
        val score = cosineSimilarity(candidate, centroid)
        return VerificationResult(
            verified = score >= threshold,
            similarity = score,
            enrolledSamples = enrolled.size
        )
    }

    /**
     * Single-pass check on a captured wake utterance buffer ("Hey Jarvis"):
     * returns both wake-phrase cadence similarity and speaker timbre similarity.
     */
    fun verifyWakeAndSpeaker(
        pcmSamples: ShortArray,
        speakerThreshold: Float = DEFAULT_THRESHOLD,
        wakeThreshold: Float = DEFAULT_WAKE_THRESHOLD
    ): WakeAndSpeakerMatch {
        val voiceSamples = loadVectors(KEY_SAMPLES, FEATURE_DIM)
        val envSamples = loadVectors(KEY_ENVELOPES, ENVELOPE_DIM)
        if (voiceSamples.size < REQUIRED_SAMPLES) {
            return WakeAndSpeakerMatch(
                wakeMatched = false,
                speakerVerified = false,
                wakeScore = 0f,
                speakerScore = 0f,
                enrolledSamples = voiceSamples.size
            )
        }

        val candidateVoice = extractVoiceprint(pcmSamples)
        val speakerScore = cosineSimilarity(candidateVoice, computeCentroid(voiceSamples, FEATURE_DIM))

        val wakeScore = if (envSamples.size >= REQUIRED_SAMPLES) {
            val candidateEnv = extractSyllableEnvelope(pcmSamples)
            // Use best match against enrolled templates + centroid blend for natural speed variations
            val centroidScore = cosineSimilarity(candidateEnv, computeCentroid(envSamples, ENVELOPE_DIM))
            val bestTemplateScore = envSamples.maxOf { cosineSimilarity(candidateEnv, it) }
            (centroidScore * 0.45f + bestTemplateScore * 0.55f).coerceIn(0f, 1f)
        } else {
            // Backward compatibility if only voice vectors exist
            speakerScore
        }

        return WakeAndSpeakerMatch(
            wakeMatched = wakeScore >= wakeThreshold,
            speakerVerified = speakerScore >= speakerThreshold,
            wakeScore = wakeScore,
            speakerScore = speakerScore,
            enrolledSamples = voiceSamples.size
        )
    }

    private fun extractSyllableEnvelope(pcm: ShortArray): FloatArray {
        val out = FloatArray(ENVELOPE_DIM)
        if (pcm.size < FRAME_SIZE) return out

        var peakAbs = 1
        for (s in pcm) {
            val a = abs(s.toInt())
            if (a > peakAbs) peakAbs = a
        }
        val trimGate = (peakAbs * 0.12).toInt().coerceAtLeast(120)

        var startIdx = 0
        while (startIdx < pcm.size - 1 && abs(pcm[startIdx].toInt()) < trimGate) startIdx++
        var endIdx = pcm.size - 1
        while (endIdx > startIdx + FRAME_SIZE && abs(pcm[endIdx].toInt()) < trimGate) endIdx--

        val activeLen = (endIdx - startIdx + 1).coerceAtLeast(ENVELOPE_DIM)
        val binLen = (activeLen / ENVELOPE_DIM).coerceAtLeast(1)
        for (bin in 0 until ENVELOPE_DIM) {
            val from = startIdx + bin * binLen
            val to = (from + binLen).coerceAtMost(endIdx + 1)
            var sumSq = 0.0
            var count = 0
            for (i in from until to) {
                val v = pcm[i].toDouble() / Short.MAX_VALUE.toDouble()
                sumSq += v * v
                count++
            }
            val rms = if (count > 0) sqrt(sumSq / count) else 0.0
            out[bin] = ln(1.0 + rms * 32.0).toFloat()
        }
        return normalize(out)
    }

    private fun extractVoiceprint(pcm: ShortArray): FloatArray {
        val features = FloatArray(FEATURE_DIM)
        if (pcm.size < FRAME_SIZE) return features

        var peakAbs = 1
        for (s in pcm) {
            val a = abs(s.toInt())
            if (a > peakAbs) peakAbs = a
        }
        val energyGate = (peakAbs.toDouble() / Short.MAX_VALUE.toDouble()) * 0.14

        val bandAccum = DoubleArray(BAND_FREQS_HZ.size)
        var voicedFrames = 0
        var zcrSum = 0.0
        var pitchSum = 0.0
        var pitchCount = 0

        var offset = 0
        while (offset + FRAME_SIZE <= pcm.size) {
            var absSum = 0.0
            var zcr = 0
            for (i in 0 until FRAME_SIZE) {
                val cur = pcm[offset + i]
                absSum += abs(cur.toInt()).toDouble() / Short.MAX_VALUE.toDouble()
                if (i > 0 && ((cur >= 0) != (pcm[offset + i - 1] >= 0))) {
                    zcr++
                }
            }
            val meanAbs = absSum / FRAME_SIZE
            if (meanAbs >= energyGate) {
                voicedFrames++
                zcrSum += zcr.toDouble() / FRAME_SIZE

                for (b in BAND_FREQS_HZ.indices) {
                    val power = goertzelPower(pcm, offset, FRAME_SIZE, BAND_FREQS_HZ[b], SAMPLE_RATE)
                    bandAccum[b] += ln(1.0 + power)
                }

                val pitchHz = estimatePitchHz(pcm, offset, FRAME_SIZE)
                if (pitchHz > 0.0) {
                    pitchSum += pitchHz
                    pitchCount++
                }
            }
            offset += HOP_SIZE
        }

        if (voicedFrames == 0) {
            for (b in BAND_FREQS_HZ.indices) {
                val len = pcm.size.coerceAtMost(FRAME_SIZE * 4)
                bandAccum[b] = ln(1.0 + goertzelPower(pcm, 0, len, BAND_FREQS_HZ[b], SAMPLE_RATE))
            }
            voicedFrames = 1
        }

        for (b in BAND_FREQS_HZ.indices) {
            features[b] = (bandAccum[b] / voicedFrames).toFloat()
        }

        val avgPitch = if (pitchCount > 0) pitchSum / pitchCount else 160.0
        features[BAND_FREQS_HZ.size] = (((avgPitch - 70.0) / 260.0).coerceIn(0.0, 1.2) * 3.0).toFloat()

        val lowBand = (features[0] + features[1] + features[2]) / 3f
        val highBand = (features[7] + features[8] + features[9]) / 3f
        features[BAND_FREQS_HZ.size + 1] = ((lowBand - highBand) * 0.5f + 1.5f).coerceAtLeast(0f)

        features[BAND_FREQS_HZ.size + 2] = ((zcrSum / voicedFrames) * 4.0).toFloat()

        return normalize(features)
    }

    private fun goertzelPower(
        pcm: ShortArray,
        offset: Int,
        length: Int,
        targetHz: Double,
        sampleRate: Int
    ): Double {
        val omega = 2.0 * PI * targetHz / sampleRate.toDouble()
        val coeff = 2.0 * cos(omega)
        var sPrev = 0.0
        var sPrev2 = 0.0
        for (i in 0 until length) {
            val win = 0.5 * (1.0 - cos(2.0 * PI * i / (length - 1)))
            val sample = (pcm[offset + i].toDouble() / Short.MAX_VALUE.toDouble()) * win
            val s = sample + coeff * sPrev - sPrev2
            sPrev2 = sPrev
            sPrev = s
        }
        val power = sPrev2 * sPrev2 + sPrev * sPrev - coeff * sPrev * sPrev2
        return (power / length).coerceAtLeast(0.0)
    }

    private fun estimatePitchHz(pcm: ShortArray, offset: Int, length: Int): Double {
        var bestLag = -1
        var bestCorr = 0.0
        var zeroLagEnergy = 0.0
        for (i in 0 until length) {
            val v = pcm[offset + i].toDouble() / Short.MAX_VALUE.toDouble()
            zeroLagEnergy += v * v
        }
        if (zeroLagEnergy < 1e-4) return 0.0

        for (lag in 50..200 step 2) {
            var corr = 0.0
            val limit = length - lag
            var i = 0
            while (i < limit) {
                val a = pcm[offset + i].toDouble() / Short.MAX_VALUE.toDouble()
                val b = pcm[offset + i + lag].toDouble() / Short.MAX_VALUE.toDouble()
                corr += a * b
                i += 2
            }
            val normCorr = (corr * 2.0) / zeroLagEnergy
            if (normCorr > bestCorr) {
                bestCorr = normCorr
                bestLag = lag
            }
        }
        return if (bestLag > 0 && bestCorr > 0.25) SAMPLE_RATE.toDouble() / bestLag.toDouble() else 0.0
    }

    private fun computeCentroid(samples: List<FloatArray>, dim: Int): FloatArray {
        val centroid = FloatArray(dim)
        for (sample in samples) {
            for (i in 0 until dim) {
                centroid[i] += sample[i]
            }
        }
        for (i in 0 until dim) {
            centroid[i] /= samples.size.toFloat()
        }
        return normalize(centroid)
    }

    private fun normalize(v: FloatArray): FloatArray {
        var normSq = 0f
        for (value in v) normSq += value * value
        val norm = sqrt(normSq)
        if (norm <= 1e-6f) return v
        return FloatArray(v.size) { idx -> v[idx] / norm }
    }

    private fun cosineSimilarity(a: FloatArray, b: FloatArray): Float {
        var dot = 0f
        var magA = 0f
        var magB = 0f
        for (i in a.indices) {
            dot += a[i] * b[i]
            magA += a[i] * a[i]
            magB += b[i] * b[i]
        }
        val denom = sqrt(magA) * sqrt(magB)
        return if (denom <= 1e-6f) 0f else (dot / denom).coerceIn(0f, 1f)
    }

    private fun loadVectors(key: String, dim: Int): List<FloatArray> {
        val raw = prefs.getString(key, null).orEmpty()
        if (raw.isBlank()) return emptyList()
        return raw.split(";").mapNotNull { row ->
            val parts = row.split(",").mapNotNull { it.toFloatOrNull() }
            if (parts.size == dim) parts.toFloatArray() else null
        }
    }

    private fun saveVectors(key: String, samples: List<FloatArray>) {
        val serialized = samples.joinToString(";") { vector ->
            vector.joinToString(",") { it.toString() }
        }
        prefs.edit().putString(key, serialized).apply()
    }

    companion object {
        private const val PREFS_NAME = "jarvis_owner_voiceprint_v2"
        private const val KEY_SAMPLES = "enrolled_samples"
        private const val KEY_ENVELOPES = "enrolled_wake_envelopes"
        private const val SAMPLE_RATE = 16000
        private const val FRAME_SIZE = 512
        private const val HOP_SIZE = 256
        private val BAND_FREQS_HZ = doubleArrayOf(
            120.0, 220.0, 360.0, 540.0, 780.0, 1100.0, 1500.0, 2000.0, 2700.0, 3400.0
        )
        private const val FEATURE_DIM = 13 // 10 vocal bands + pitch + tilt + zcr
        private const val ENVELOPE_DIM = 24 // 24-bin trimmed syllable cadence contour
        const val REQUIRED_SAMPLES = 3
        const val DEFAULT_THRESHOLD = 0.68f
        const val DEFAULT_WAKE_THRESHOLD = 0.62f
    }
}

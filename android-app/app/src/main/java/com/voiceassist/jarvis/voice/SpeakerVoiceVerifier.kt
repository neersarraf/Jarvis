package com.voiceassist.jarvis.voice

import android.content.Context
import kotlin.math.abs
import kotlin.math.sqrt

data class VerificationResult(
    val verified: Boolean,
    val similarity: Float,
    val enrolledSamples: Int
)

class SpeakerVoiceVerifier(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun enrolledSampleCount(): Int = loadSamples().size

    fun isEnrolled(): Boolean = enrolledSampleCount() >= REQUIRED_SAMPLES

    fun clearEnrollment() {
        prefs.edit().remove(KEY_SAMPLES).apply()
    }

    fun enrollSample(pcmSamples: ShortArray): Int {
        val vector = extractVoiceprint(pcmSamples)
        val existing = loadSamples().toMutableList()
        if (existing.size >= REQUIRED_SAMPLES) {
            existing.removeAt(0)
        }
        existing.add(vector)
        saveSamples(existing)
        return existing.size
    }

    fun verify(pcmSamples: ShortArray, threshold: Float = DEFAULT_THRESHOLD): VerificationResult {
        val enrolled = loadSamples()
        if (enrolled.size < REQUIRED_SAMPLES) {
            return VerificationResult(verified = false, similarity = 0f, enrolledSamples = enrolled.size)
        }
        val candidate = extractVoiceprint(pcmSamples)
        val centroid = FloatArray(BAND_COUNT)
        for (sample in enrolled) {
            for (i in 0 until BAND_COUNT) {
                centroid[i] += sample[i]
            }
        }
        for (i in 0 until BAND_COUNT) {
            centroid[i] /= enrolled.size.toFloat()
        }
        val score = cosineSimilarity(candidate, centroid)
        return VerificationResult(
            verified = score >= threshold,
            similarity = score,
            enrolledSamples = enrolled.size
        )
    }

    private fun extractVoiceprint(pcm: ShortArray): FloatArray {
        val features = FloatArray(BAND_COUNT)
        if (pcm.isEmpty()) return features
        val chunkSize = (pcm.size / BAND_COUNT).coerceAtLeast(1)
        for (band in 0 until BAND_COUNT) {
            val start = band * chunkSize
            val end = ((band + 1) * chunkSize).coerceAtMost(pcm.size)
            if (start >= end) break
            var energySum = 0.0
            var zeroCrossings = 0
            for (i in start until end) {
                val sample = pcm[i].toDouble() / Short.MAX_VALUE.toDouble()
                energySum += abs(sample)
                if (i > start && ((pcm[i] >= 0) != (pcm[i - 1] >= 0))) {
                    zeroCrossings++
                }
            }
            val length = (end - start).toDouble()
            val meanEnergy = energySum / length
            val zcr = zeroCrossings.toDouble() / length
            features[band] = (meanEnergy * 0.7 + zcr * 0.3).toFloat()
        }
        return normalize(features)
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

    private fun loadSamples(): List<FloatArray> {
        val raw = prefs.getString(KEY_SAMPLES, null).orEmpty()
        if (raw.isBlank()) return emptyList()
        return raw.split(";").mapNotNull { row ->
            val parts = row.split(",").mapNotNull { it.toFloatOrNull() }
            if (parts.size == BAND_COUNT) parts.toFloatArray() else null
        }
    }

    private fun saveSamples(samples: List<FloatArray>) {
        val serialized = samples.joinToString(";") { vector ->
            vector.joinToString(",") { it.toString() }
        }
        prefs.edit().putString(KEY_SAMPLES, serialized).apply()
    }

    companion object {
        private const val PREFS_NAME = "jarvis_owner_voiceprint"
        private const val KEY_SAMPLES = "enrolled_samples"
        private const val BAND_COUNT = 12
        const val REQUIRED_SAMPLES = 3
        const val DEFAULT_THRESHOLD = 0.80f
    }
}

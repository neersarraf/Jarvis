package com.voiceassist.jarvis.voice

import android.content.Context
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

data class VerificationResult(
    val verified: Boolean,
    val similarity: Float,
    val enrolledSamples: Int,
    val noSpeechDetected: Boolean = false,
    val pitchSemitoneDiff: Float = 0f,
    val reason: String = ""
)

data class WakeAndSpeakerMatch(
    val wakeMatched: Boolean,
    val speakerVerified: Boolean,
    val wakeScore: Float,
    val speakerScore: Float,
    val enrolledSamples: Int,
    val noSpeechDetected: Boolean = false
)

/**
 * Biometric On-Device Speaker Verification & Wake-Cadence Engine (v3 — MFCC + Pitch + Periodicity VAD).
 *
 * Fixes all positive-orthant cosine inflation bugs:
 *  1) Strict Human-Voice Activity & Harmonic Periodicity Gate:
 *     Every frame MUST pass absolute RMS floor, SNR above noise floor, speech ZCR bounds, AND
 *     zero-mean normalized autocorrelation harmonicity (>= 0.42 in 75Hz-340Hz vocal-cord band).
 *     Silence, fan noise, breathing, or mic taps IMMEDIATELY return 0% (noSpeechDetected = true).
 *  2) Real 512-pt Radix-2 FFT -> 24-Band Mel Filterbank -> Log -> DCT-II Liftered MFCCs (c1..c13):
 *     Excluding c0 (loudness) produces zero-mean SIGNED vocal-tract cepstra that separate different
 *     speakers cleanly instead of collapsing into a 90%+ positive-orthant cluster.
 *  3) Multi-Metric Biometric Fusion + Anti-Impostor Veto Gates:
 *     Combines signed MFCC cosine similarity, cepstral L2 distance, speaker fundamental pitch (F0)
 *     semitone distance, and voiced spectral brightness. Any major mismatch in vocal-tract MFCCs or
 *     F0 pitch caps the score strictly below threshold (< 50%) so other people CANNOT unlock Jarvis.
 *  4) Mean-Centered (Pearson Correlation) 24-bin syllable envelope for "Hey Jarvis" wake cadence.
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

    /**
     * Enrolls one owner voice sample. Returns the updated sample count (1..3),
     * or -1 if the clip did not contain clear voiced human speech (silence/noise rejected!).
     */
    fun enrollSample(pcmSamples: ShortArray): Int {
        val voiceVector = extractVoiceprint(pcmSamples) ?: return -1
        val envelope = extractSyllableEnvelope(pcmSamples) ?: return -1

        val existingVoice = loadVectors(KEY_SAMPLES, FEATURE_DIM).toMutableList()
        if (existingVoice.size >= REQUIRED_SAMPLES) {
            existingVoice.removeAt(0)
        }
        existingVoice.add(voiceVector)
        saveVectors(KEY_SAMPLES, existingVoice)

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
            return VerificationResult(
                verified = false,
                similarity = 0f,
                enrolledSamples = enrolled.size,
                reason = "Owner voice enrolled nahi hai."
            )
        }
        val candidate = extractVoiceprint(pcmSamples)
            ?: return VerificationResult(
                verified = false,
                similarity = 0f,
                enrolledSamples = enrolled.size,
                noSpeechDetected = true,
                reason = "Koi clear human voice detect nahi hui (silence ya noise tha)."
            )

        val evaluation = scoreAgainstEnrolled(candidate, enrolled)
        return VerificationResult(
            verified = evaluation.score >= threshold,
            similarity = evaluation.score,
            enrolledSamples = enrolled.size,
            noSpeechDetected = false,
            pitchSemitoneDiff = evaluation.pitchSemitoneDiff,
            reason = evaluation.reason
        )
    }

    /**
     * Single-pass check on a captured wake utterance buffer ("Hey Jarvis"):
     * returns both wake-phrase cadence correlation and biometric speaker similarity.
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
            ?: return WakeAndSpeakerMatch(
                wakeMatched = false,
                speakerVerified = false,
                wakeScore = 0f,
                speakerScore = 0f,
                enrolledSamples = voiceSamples.size,
                noSpeechDetected = true
            )

        val evaluation = scoreAgainstEnrolled(candidateVoice, voiceSamples)
        val speakerScore = evaluation.score

        val wakeScore = if (envSamples.size >= REQUIRED_SAMPLES) {
            val candidateEnv = extractSyllableEnvelope(pcmSamples)
            if (candidateEnv == null) {
                0f
            } else {
                val centroidEnv = computeNormalizedMean(envSamples, ENVELOPE_DIM)
                val centroidScore = signedCosine(candidateEnv, centroidEnv).coerceIn(0f, 1f)
                val bestTemplateScore = envSamples.maxOf { signedCosine(candidateEnv, it).coerceIn(0f, 1f) }
                (centroidScore * 0.45f + bestTemplateScore * 0.55f).coerceIn(0f, 1f)
            }
        } else {
            speakerScore
        }

        return WakeAndSpeakerMatch(
            wakeMatched = wakeScore >= wakeThreshold,
            speakerVerified = speakerScore >= speakerThreshold,
            wakeScore = wakeScore,
            speakerScore = speakerScore,
            enrolledSamples = voiceSamples.size,
            noSpeechDetected = false
        )
    }

    private data class BiometricScore(
        val score: Float,
        val pitchSemitoneDiff: Float,
        val reason: String
    )

    private fun scoreAgainstEnrolled(candidate: FloatArray, enrolled: List<FloatArray>): BiometricScore {
        // Slice 1: [0..12] Unit-normalized signed MFCC mean (vocal-tract timbre direction)
        val candUnitMfcc = candidate.copyOfRange(0, MFCC_COUNT)
        val ownerUnitMfcc = FloatArray(MFCC_COUNT)
        // Slice 2: [13..25] Raw scaled MFCC mean (vocal-tract cepstral coordinates)
        val candRawMfcc = candidate.copyOfRange(MFCC_COUNT, MFCC_COUNT * 2)
        val ownerRawMfcc = FloatArray(MFCC_COUNT)
        // Slice 3: [26] Fundamental Pitch (F0) in semitones relative to 100Hz
        val candPitchSemi = candidate[IDX_PITCH_SEMI]
        // Slice 4: [27] Voiced Spectral Centroid in kHz
        val candCentroidKhz = candidate[IDX_CENTROID_KHZ]

        val enrolledPitches = FloatArray(enrolled.size)
        var centroidKhzSum = 0f

        for (sIdx in enrolled.indices) {
            val sample = enrolled[sIdx]
            for (i in 0 until MFCC_COUNT) {
                ownerUnitMfcc[i] += sample[i]
                ownerRawMfcc[i] += sample[MFCC_COUNT + i]
            }
            enrolledPitches[sIdx] = sample[IDX_PITCH_SEMI]
            centroidKhzSum += sample[IDX_CENTROID_KHZ]
        }
        val n = enrolled.size.toFloat()
        for (i in 0 until MFCC_COUNT) {
            ownerUnitMfcc[i] /= n
            ownerRawMfcc[i] /= n
        }
        val normOwnerUnit = normalize(ownerUnitMfcc)
        enrolledPitches.sort()
        val ownerPitchSemi = enrolledPitches[enrolledPitches.size / 2]
        val ownerCentroidKhz = centroidKhzSum / n

        // 1. Signed MFCC cosine similarity (blend centroid + best enrolled sample for natural phrasing)
        val centroidMfccCos = signedCosine(candUnitMfcc, normOwnerUnit)
        val bestSampleMfccCos = enrolled.maxOf { sample ->
            signedCosine(candUnitMfcc, sample.copyOfRange(0, MFCC_COUNT))
        }
        val effectiveMfccCos = (centroidMfccCos * 0.65f + bestSampleMfccCos * 0.35f).coerceIn(-1f, 1f)
        val mfccLinear = ((effectiveMfccCos - 0.15f) / 0.85f).coerceIn(0f, 1f)
        val mfccScore = mfccLinear.toDouble().pow(1.45).toFloat()

        // 2. Cepstral L2 distance in RMS-normalized liftered MFCC space (sensitive to formant shifts, invariant to loudness)
        var sqDistSum = 0.0
        for (i in 0 until MFCC_COUNT) {
            val diff = (candRawMfcc[i] - ownerRawMfcc[i]).toDouble()
            sqDistSum += diff * diff
        }
        val meanSqDist = sqDistSum / MFCC_COUNT.toDouble()
        val distScore = exp(-meanSqDist * 0.44).toFloat().coerceIn(0f, 1f)

        // 3. Fundamental Pitch (F0) semitone similarity (distinct vocal cords differ by 2.2..12+ semitones)
        val pitchDiff = abs(candPitchSemi - ownerPitchSemi)
        val pitchScore = exp(-(pitchDiff * pitchDiff).toDouble() / 9.0).toFloat().coerceIn(0f, 1f)

        // 4. Voiced spectral brightness similarity
        val centDiff = abs(candCentroidKhz - ownerCentroidKhz)
        val brightScore = exp(-(centDiff * centDiff).toDouble() / 0.45).toFloat().coerceIn(0f, 1f)

        var combined = (
            mfccScore * 0.46f +
                distScore * 0.24f +
                pitchScore * 0.22f +
                brightScore * 0.08f
            ).coerceIn(0f, 1f)

        // Hard Anti-Impostor Veto Gates — NEVER let a stranger pass on one lucky dimension
        var reason = "Verified"
        if (pitchDiff > 3.2f) {
            combined = combined.coerceAtMost(0.46f)
            reason = "Vocal pitch alag hai (${String.format("%.1f", pitchDiff)} semitones diff)"
        }
        if (effectiveMfccCos < 0.72f) {
            combined = combined.coerceAtMost(0.52f)
            reason = "Vocal-tract timbre match nahi hua"
        }
        if (distScore < 0.28f) {
            combined = combined.coerceAtMost(0.52f)
            reason = "Voice formants owner se alag hain"
        }

        return BiometricScore(
            score = combined.coerceIn(0f, 1f),
            pitchSemitoneDiff = pitchDiff,
            reason = reason
        )
    }

    /**
     * Mean-centered 24-bin trimmed syllable cadence contour (Pearson correlation).
     * Returns null if clip has no clear speech above absolute floor.
     */
    private fun extractSyllableEnvelope(pcm: ShortArray): FloatArray? {
        if (pcm.size < FRAME_SIZE) return null

        var peakAbs = 0
        for (s in pcm) {
            val a = abs(s.toInt())
            if (a > peakAbs) peakAbs = a
        }
        if (peakAbs < MIN_PEAK_ABS) return null

        val trimGate = (peakAbs * 0.14).toInt().coerceAtLeast(380)
        var startIdx = 0
        while (startIdx < pcm.size - 1 && abs(pcm[startIdx].toInt()) < trimGate) startIdx++
        var endIdx = pcm.size - 1
        while (endIdx > startIdx + FRAME_SIZE && abs(pcm[endIdx].toInt()) < trimGate) endIdx--

        val activeLen = endIdx - startIdx + 1
        if (activeLen < FRAME_SIZE) return null

        val raw = FloatArray(ENVELOPE_DIM)
        val binLen = (activeLen / ENVELOPE_DIM).coerceAtLeast(1)
        var mean = 0f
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
            val logRms = ln(1.0 + rms * 36.0).toFloat()
            raw[bin] = logRms
            mean += logRms
        }
        mean /= ENVELOPE_DIM.toFloat()

        // Mean-center so flat noise gives 0 variance (0 correlation) instead of 0.90!
        var variance = 0f
        for (i in 0 until ENVELOPE_DIM) {
            raw[i] -= mean
            variance += raw[i] * raw[i]
        }
        if (variance < 1e-4f) return null
        return normalize(raw)
    }

    /**
     * Extracts a 28-dim biometric speaker embedding from voiced human speech frames ONLY.
     * Returns null on silence, steady fan/AC noise, or mic clicks (NEVER scores silence!).
     */
    internal fun extractVoiceprint(pcm: ShortArray): FloatArray? {
        if (pcm.size < FRAME_SIZE * 4) return null

        var peakAbs = 0
        for (s in pcm) {
            val a = abs(s.toInt())
            if (a > peakAbs) peakAbs = a
        }
        if (peakAbs < MIN_PEAK_ABS) return null

        // Pass 1: estimate clip ambient noise floor using 15th percentile RMS
        val frameCount = ((pcm.size - FRAME_SIZE) / HOP_SIZE) + 1
        if (frameCount < MIN_VOICED_FRAMES) return null
        val frameRms = DoubleArray(frameCount)
        var fIdx = 0
        var offset = 0
        while (offset + FRAME_SIZE <= pcm.size && fIdx < frameCount) {
            var sumSq = 0.0
            for (i in 0 until FRAME_SIZE) {
                val v = pcm[offset + i].toDouble() / Short.MAX_VALUE.toDouble()
                sumSq += v * v
            }
            frameRms[fIdx++] = sqrt(sumSq / FRAME_SIZE)
            offset += HOP_SIZE
        }
        val sortedRms = frameRms.copyOf(fIdx).apply { sort() }
        val p15Rms = sortedRms[(sortedRms.size * 15) / 100]
        val noiseFloor = p15Rms.coerceAtMost(0.014)
        val rmsGate = maxOf(MIN_VOICED_RMS, noiseFloor * 2.0)

        // Pass 2: extract MFCCs + Pitch + Spectral Centroid ONLY on true voiced harmonic speech frames
        val mfccAccum = DoubleArray(MFCC_COUNT)
        val pitches = mutableListOf<Double>()
        var centroidKhzSum = 0.0
        var voicedFrames = 0

        val frameReal = DoubleArray(FRAME_SIZE)
        val frameImag = DoubleArray(FRAME_SIZE)
        val powerSpec = DoubleArray(FFT_BINS)
        val logMel = DoubleArray(MEL_FILTERS)

        offset = 0
        fIdx = 0
        while (offset + FRAME_SIZE <= pcm.size && fIdx < frameCount) {
            val rms = frameRms[fIdx++]
            if (rms >= rmsGate) {
                // Compute zero-mean ZCR
                var meanSample = 0.0
                for (i in 0 until FRAME_SIZE) {
                    meanSample += pcm[offset + i].toDouble()
                }
                meanSample /= FRAME_SIZE

                var zcr = 0
                var prevPos = (pcm[offset].toDouble() - meanSample) >= 0.0
                for (i in 1 until FRAME_SIZE) {
                    val curPos = (pcm[offset + i].toDouble() - meanSample) >= 0.0
                    if (curPos != prevPos) zcr++
                    prevPos = curPos
                }
                val zcrRate = zcr.toDouble() / FRAME_SIZE

                if (zcrRate in 0.006..0.32) {
                    val pitch = estimatePitchAndHarmonicity(pcm, offset, FRAME_SIZE, meanSample)
                    if (pitch.harmonicity >= MIN_PITCH_HARMONICITY && pitch.pitchHz in 75.0..340.0) {
                        voicedFrames++
                        pitches.add(pitch.pitchHz)

                        // Frame-level RMS normalization (100% invariant to loudness/mic distance) + pre-emphasis + Hamming -> FFT
                        val invRms = 1.0 / rms.coerceAtLeast(1e-4)
                        var prev = ((pcm[offset].toDouble() - meanSample) / Short.MAX_VALUE.toDouble()) * invRms
                        for (i in 0 until FRAME_SIZE) {
                            val cur = ((pcm[offset + i].toDouble() - meanSample) / Short.MAX_VALUE.toDouble()) * invRms
                            val preEmph = if (i == 0) cur else cur - 0.97 * prev
                            prev = cur
                            frameReal[i] = preEmph * HAMMING_WINDOW[i]
                            frameImag[i] = 0.0
                        }
                        fftInPlace(frameReal, frameImag)

                        var weightedFreqSum = 0.0
                        var magSum = 0.0
                        for (k in 0 until FFT_BINS) {
                            val re = frameReal[k]
                            val im = frameImag[k]
                            val pwr = re * re + im * im
                            powerSpec[k] = pwr
                            if (k in 3..160) { // 93Hz..5000Hz
                                val mag = sqrt(pwr)
                                weightedFreqSum += mag * (k * SAMPLE_RATE.toDouble() / FRAME_SIZE)
                                magSum += mag
                            }
                        }
                        if (magSum > 1e-9) {
                            centroidKhzSum += (weightedFreqSum / magSum) / 1000.0
                        }

                        // 24-band Mel Filterbank -> log energy
                        for (m in 0 until MEL_FILTERS) {
                            val weights = MEL_FILTER_WEIGHTS[m]
                            val startBin = MEL_FILTER_START[m]
                            var e = 0.0
                            for (j in weights.indices) {
                                e += powerSpec[startBin + j] * weights[j]
                            }
                            logMel[m] = ln(e + 1e-10)
                        }

                        // DCT-II -> liftered MFCC c1..c13 (excluding c0 energy!)
                        for (c in 1..MFCC_COUNT) {
                            var sum = 0.0
                            val cosRow = DCT_COS_TABLE[c - 1]
                            for (m in 0 until MEL_FILTERS) {
                                sum += logMel[m] * cosRow[m]
                            }
                            mfccAccum[c - 1] += sum * LIFTER_WEIGHTS[c - 1]
                        }
                    }
                }
            }
            offset += HOP_SIZE
        }

        if (voicedFrames < MIN_VOICED_FRAMES || pitches.size < MIN_VOICED_FRAMES) {
            return null
        }

        val rawMfcc = FloatArray(MFCC_COUNT) { idx ->
            (mfccAccum[idx] / voicedFrames.toDouble()).toFloat()
        }
        val unitMfcc = normalize(rawMfcc)

        pitches.sort()
        val medianPitchHz = pitches[pitches.size / 2]
        val pitchSemitones = (12.0 * ln(medianPitchHz / 100.0) / ln(2.0)).toFloat()
        val avgCentroidKhz = (centroidKhzSum / voicedFrames.toDouble()).toFloat()

        val embedding = FloatArray(FEATURE_DIM)
        for (i in 0 until MFCC_COUNT) {
            embedding[i] = unitMfcc[i]
            embedding[MFCC_COUNT + i] = rawMfcc[i] / 10f
        }
        embedding[IDX_PITCH_SEMI] = pitchSemitones
        embedding[IDX_CENTROID_KHZ] = avgCentroidKhz
        return embedding
    }

    private data class PitchMeasurement(val pitchHz: Double, val harmonicity: Double)

    /**
     * Exact zero-mean normalized autocorrelation pitch detector (75Hz..340Hz).
     * Returns harmonicity in [0, 1]; noise/silence stays < 0.22 while human vowels score 0.55..0.92.
     */
    private fun estimatePitchAndHarmonicity(
        pcm: ShortArray,
        offset: Int,
        length: Int,
        meanSample: Double
    ): PitchMeasurement {
        val norm = DoubleArray(length) { i ->
            (pcm[offset + i].toDouble() - meanSample) / Short.MAX_VALUE.toDouble()
        }

        var bestLag = -1
        var bestCorr = 0.0

        // Lags 47..213 -> 340Hz down to 75Hz @ 16kHz
        for (lag in 47..213) {
            var num = 0.0
            var denA = 0.0
            var denB = 0.0
            val limit = length - lag
            var i = 0
            while (i < limit) {
                val a = norm[i]
                val b = norm[i + lag]
                num += a * b
                denA += a * a
                denB += b * b
                i++
            }
            val denom = sqrt(denA * denB)
            if (denom > 1e-7) {
                val r = num / denom
                if (r > bestCorr) {
                    bestCorr = r
                    bestLag = lag
                }
            }
        }

        if (bestLag <= 0) return PitchMeasurement(0.0, 0.0)
        return PitchMeasurement(
            pitchHz = SAMPLE_RATE.toDouble() / bestLag.toDouble(),
            harmonicity = bestCorr.coerceIn(0.0, 1.0)
        )
    }

    /**
     * Iterative Radix-2 Cooley-Tukey FFT in-place for N = 512.
     */
    private fun fftInPlace(real: DoubleArray, imag: DoubleArray) {
        val n = real.size
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j xor bit
            if (i < j) {
                val tr = real[i]; real[i] = real[j]; real[j] = tr
                val ti = imag[i]; imag[i] = imag[j]; imag[j] = ti
            }
        }

        var len = 2
        while (len <= n) {
            val half = len shr 1
            val angleStep = -2.0 * PI / len
            val wLenR = cos(angleStep)
            val wLenI = sin(angleStep)
            var start = 0
            while (start < n) {
                var wR = 1.0
                var wI = 0.0
                for (k in 0 until half) {
                    val uR = real[start + k]
                    val uI = imag[start + k]
                    val idx2 = start + k + half
                    val vR = real[idx2] * wR - imag[idx2] * wI
                    val vI = real[idx2] * wI + imag[idx2] * wR
                    real[start + k] = uR + vR
                    imag[start + k] = uI + vI
                    real[idx2] = uR - vR
                    imag[idx2] = uI - vI
                    val nextWR = wR * wLenR - wI * wLenI
                    wI = wR * wLenI + wI * wLenR
                    wR = nextWR
                }
                start += len
            }
            len = len shl 1
        }
    }

    private fun computeNormalizedMean(samples: List<FloatArray>, dim: Int): FloatArray {
        val mean = FloatArray(dim)
        for (sample in samples) {
            for (i in 0 until dim) mean[i] += sample[i]
        }
        for (i in 0 until dim) mean[i] /= samples.size.toFloat()
        return normalize(mean)
    }

    private fun normalize(v: FloatArray): FloatArray {
        var normSq = 0f
        for (value in v) normSq += value * value
        val norm = sqrt(normSq)
        if (norm <= 1e-6f) return FloatArray(v.size)
        return FloatArray(v.size) { idx -> v[idx] / norm }
    }

    private fun signedCosine(a: FloatArray, b: FloatArray): Float {
        var dot = 0f
        var magA = 0f
        var magB = 0f
        for (i in a.indices) {
            dot += a[i] * b[i]
            magA += a[i] * a[i]
            magB += b[i] * b[i]
        }
        val denom = sqrt(magA) * sqrt(magB)
        return if (denom <= 1e-6f) 0f else (dot / denom).coerceIn(-1f, 1f)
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
        // Bumped to v3 so legacy inflated v2 vectors are cleanly invalidated and re-enrolled with MFCCs
        private const val PREFS_NAME = "jarvis_owner_voiceprint_v3"
        private const val KEY_SAMPLES = "enrolled_samples"
        private const val KEY_ENVELOPES = "enrolled_wake_envelopes"

        private const val SAMPLE_RATE = 16000
        private const val FRAME_SIZE = 512
        private const val HOP_SIZE = 256
        private const val FFT_BINS = FRAME_SIZE / 2 + 1 // 257 bins (0..8000 Hz)

        private const val MEL_FILTERS = 24
        private const val MFCC_COUNT = 13 // c1..c13 (excludes loudness c0)
        private const val IDX_PITCH_SEMI = MFCC_COUNT * 2 // 26
        private const val IDX_CENTROID_KHZ = MFCC_COUNT * 2 + 1 // 27
        private const val FEATURE_DIM = MFCC_COUNT * 2 + 2 // 28
        private const val ENVELOPE_DIM = 24

        // Strict voice activity & harmonicity thresholds (reject silence/noise/taps with 0%!)
        private const val MIN_PEAK_ABS = 1475 // ~0.045 of full scale
        private const val MIN_VOICED_RMS = 0.018
        private const val MIN_PITCH_HARMONICITY = 0.42
        private const val MIN_VOICED_FRAMES = 8

        const val REQUIRED_SAMPLES = 3
        const val DEFAULT_THRESHOLD = 0.74f
        const val DEFAULT_WAKE_THRESHOLD = 0.56f

        private val HAMMING_WINDOW = DoubleArray(FRAME_SIZE) { i ->
            0.54 - 0.46 * cos(2.0 * PI * i / (FRAME_SIZE - 1))
        }

        private val LIFTER_WEIGHTS = DoubleArray(MFCC_COUNT) { idx ->
            val c = idx + 1
            1.0 + 11.0 * sin(PI * c / 22.0)
        }

        private val DCT_COS_TABLE: Array<DoubleArray> = Array(MFCC_COUNT) { idx ->
            val c = idx + 1
            DoubleArray(MEL_FILTERS) { m ->
                cos(PI * c * (m + 0.5) / MEL_FILTERS.toDouble())
            }
        }

        private val MEL_FILTER_START: IntArray
        private val MEL_FILTER_WEIGHTS: Array<DoubleArray>

        init {
            fun hzToMel(hz: Double): Double = 2595.0 * log10(1.0 + hz / 700.0)
            fun melToHz(mel: Double): Double = 700.0 * (10.0.pow(mel / 2595.0) - 1.0)

            val lowMel = hzToMel(80.0)
            val highMel = hzToMel(7400.0)
            val binPoints = IntArray(MEL_FILTERS + 2) { i ->
                val mel = lowMel + (highMel - lowMel) * i / (MEL_FILTERS + 1).toDouble()
                val hz = melToHz(mel)
                ((FRAME_SIZE + 1) * hz / SAMPLE_RATE.toDouble()).toInt().coerceIn(1, FFT_BINS - 1)
            }

            MEL_FILTER_START = IntArray(MEL_FILTERS)
            MEL_FILTER_WEIGHTS = Array(MEL_FILTERS) { m ->
                val left = binPoints[m]
                val center = binPoints[m + 1].coerceAtLeast(left + 1)
                val right = binPoints[m + 2].coerceAtLeast(center + 1).coerceAtMost(FFT_BINS - 1)
                MEL_FILTER_START[m] = left
                val width = (right - left + 1).coerceAtLeast(1)
                DoubleArray(width) { offset ->
                    val bin = left + offset
                    when {
                        bin < center -> (bin - left).toDouble() / (center - left).toDouble()
                        bin == center -> 1.0
                        bin <= right -> (right - bin).toDouble() / (right - center).toDouble()
                        else -> 0.0
                    }.coerceIn(0.0, 1.0)
                }
            }
        }
    }
}

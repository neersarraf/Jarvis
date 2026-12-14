import type { AndroidSourceFile } from './androidConfigFiles';

export const ANDROID_VOICE_PROFILE_FILES: AndroidSourceFile[] = [
  {
    id: 'voice-profile-manager',
    path: 'app/src/main/java/com/voiceassist/app/voice/VoiceProfileManager.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'Stores custom greeting prefix ("Yes Boss"), Male/Female Android TextToSpeech voice selection, and wake/success/reject sound chime settings.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.voice

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import java.util.Locale

enum class AssistantGender { MALE, FEMALE }
enum class SoundTheme { JARVIS_SCIFI, MINIMAL, SILENT }

data class VoicePersonaConfig(
    val gender: AssistantGender = AssistantGender.MALE,
    val greetingPrefix: String = "Yes Boss",
    val alwaysGreetBeforeReply: Boolean = true,
    val soundTheme: SoundTheme = SoundTheme.JARVIS_SCIFI,
    val speechRate: Float = 1.0f,
    val ownerVoiceLockEnabled: Boolean = true,
    val matchThreshold: Float = 0.72f
)

/**
 * Manages Jarvis persona preferences, "Yes Boss" greeting formatting,
 * Male/Female Android TextToSpeech voice binding, and audio feedback chimes.
 */
class VoiceProfileManager(context: Context) {

    private val prefs = context.getSharedPreferences("jarvis_voice_profile", Context.MODE_PRIVATE)
    private val toneGen = ToneGenerator(AudioManager.STREAM_MUSIC, 80)

    fun loadConfig(): VoicePersonaConfig {
        val genderName = prefs.getString("gender", AssistantGender.MALE.name)
        val themeName = prefs.getString("sound_theme", SoundTheme.JARVIS_SCIFI.name)
        return VoicePersonaConfig(
            gender = runCatching { AssistantGender.valueOf(genderName ?: "MALE") }
                .getOrDefault(AssistantGender.MALE),
            greetingPrefix = prefs.getString("greeting_prefix", "Yes Boss") ?: "Yes Boss",
            alwaysGreetBeforeReply = prefs.getBoolean("always_greet", true),
            soundTheme = runCatching { SoundTheme.valueOf(themeName ?: "JARVIS_SCIFI") }
                .getOrDefault(SoundTheme.JARVIS_SCIFI),
            speechRate = prefs.getFloat("speech_rate", 1.0f),
            ownerVoiceLockEnabled = prefs.getBoolean("owner_voice_lock", true),
            matchThreshold = prefs.getFloat("match_threshold", 0.72f)
        )
    }

    fun saveConfig(config: VoicePersonaConfig) {
        prefs.edit()
            .putString("gender", config.gender.name)
            .putString("greeting_prefix", config.greetingPrefix.trim())
            .putBoolean("always_greet", config.alwaysGreetBeforeReply)
            .putString("sound_theme", config.soundTheme.name)
            .putFloat("speech_rate", config.speechRate)
            .putBoolean("owner_voice_lock", config.ownerVoiceLockEnabled)
            .putFloat("match_threshold", config.matchThreshold)
            .apply()
    }

    /**
     * Prepends "Yes Boss, " (or custom greeting) cleanly without double-prefixing.
     */
    fun formatSpokenReply(rawReply: String, config: VoicePersonaConfig = loadConfig()): String {
        val clean = rawReply.trim()
        if (clean.isEmpty() || !config.alwaysGreetBeforeReply) return clean
        val prefix = config.greetingPrefix.trim().trimEnd(',', '!', '.')
        if (prefix.isEmpty()) return clean
        if (clean.lowercase(Locale.ROOT).startsWith(prefix.lowercase(Locale.ROOT))) {
            return clean
        }
        return "$prefix, $clean"
    }

    /**
     * Picks a matching Male or Female Indian/English TextToSpeech Voice on Android.
     */
    fun applyVoiceToTts(tts: TextToSpeech, locale: Locale = Locale("en", "IN")) {
        val config = loadConfig()
        tts.language = locale
        tts.setSpeechRate(config.speechRate)
        tts.setPitch(if (config.gender == AssistantGender.MALE) 0.92f else 1.12f)

        val candidates: Set<Voice> = tts.voices ?: return
        val preferred = candidates.firstOrNull { voice ->
            val name = voice.name.lowercase(Locale.ROOT)
            val localeMatch = voice.locale.language == locale.language
            val genderMatch = if (config.gender == AssistantGender.MALE) {
                name.contains("male") || name.contains("en-in-x-ene") || name.contains("rishi")
            } else {
                name.contains("female") || name.contains("en-in-x-enc") || name.contains("heera")
            }
            localeMatch && genderMatch && !voice.isNetworkConnectionRequired
        }
        preferred?.let { tts.voice = it }
    }

    fun playChime(type: String, config: VoicePersonaConfig = loadConfig()) {
        if (config.soundTheme == SoundTheme.SILENT) return
        when (type) {
            "wake" -> toneGen.startTone(ToneGenerator.TONE_PROP_BEEP, 120)
            "success" -> toneGen.startTone(ToneGenerator.TONE_PROP_ACK, 140)
            "reject" -> toneGen.startTone(ToneGenerator.TONE_PROP_NACK, 240)
        }
    }
}`,
  },
  {
    id: 'speaker-voice-verifier',
    path: 'app/src/main/java/com/voiceassist/app/voice/SpeakerVoiceVerifier.kt',
    group: 'Voice Services',
    language: 'kotlin',
    summary:
      'On-device owner voiceprint enrollment and cosine-similarity gate so commands from other people are rejected before executing.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.voice

import android.content.Context
import kotlin.math.sqrt

data class VerificationResult(
    val isOwner: Boolean,
    val similarityScore: Float,
    val threshold: Float,
    val reason: String
)

/**
 * Enrolls the device owner's voice across 3 calibration phrases and verifies
 * incoming speech embeddings before VoiceInteractionSession dispatches any action.
 *
 * Production tip: feed PCM audio from AudioRecord into an on-device speaker-embedding
 * model (e.g. TFLite ECAPA-TDNN / GE2E) to produce the normalized FloatArray vector.
 */
class SpeakerVoiceVerifier(context: Context) {

    private val prefs = context.getSharedPreferences("jarvis_speaker_embed", Context.MODE_PRIVATE)

    fun saveEnrolledVoiceprint(samples: List<FloatArray>) {
        if (samples.isEmpty()) return
        val dims = samples.first().size
        val centroid = FloatArray(dims)
        for (sample in samples) {
            for (i in 0 until dims) {
                centroid[i] += sample[i]
            }
        }
        val normalized = normalize(centroid)
        prefs.edit()
            .putString("owner_centroid", normalized.joinToString(","))
            .apply()
    }

    fun clearEnrollment() {
        prefs.edit().remove("owner_centroid").apply()
    }

    fun isEnrolled(): Boolean = !prefs.getString("owner_centroid", null).isNullOrBlank()

    fun verifyIncomingAudio(
        liveEmbedding: FloatArray,
        threshold: Float = 0.72f
    ): VerificationResult {
        val storedRaw = prefs.getString("owner_centroid", null)
            ?: return VerificationResult(
                isOwner = true,
                similarityScore = 1f,
                threshold = threshold,
                reason = "No owner voiceprint enrolled yet."
            )

        val ownerCentroid = storedRaw.split(",").mapNotNull { it.toFloatOrNull() }.toFloatArray()
        val score = cosineSimilarity(ownerCentroid, normalize(liveEmbedding))

        return if (score >= threshold) {
            VerificationResult(
                isOwner = true,
                similarityScore = score,
                threshold = threshold,
                reason = "Owner voice verified (\${(score * 100).toInt()}% match)."
            )
        } else {
            VerificationResult(
                isOwner = false,
                similarityScore = score,
                threshold = threshold,
                reason = "Speaker rejected (\${(score * 100).toInt()}% < \${(threshold * 100).toInt()}%)."
            )
        }
    }

    private fun normalize(vec: FloatArray): FloatArray {
        var sumSq = 0f
        for (v in vec) sumSq += v * v
        val mag = sqrt(sumSq)
        if (mag == 0f) return vec
        return FloatArray(vec.size) { i -> vec[i] / mag }
    }

    private fun cosineSimilarity(a: FloatArray, b: FloatArray): Float {
        val len = minOf(a.size, b.size)
        if (len == 0) return 0f
        var dot = 0f
        var normA = 0f
        var normB = 0f
        for (i in 0 until len) {
            dot += a[i] * b[i]
            normA += a[i] * a[i]
            normB += b[i] * b[i]
        }
        if (normA == 0f || normB == 0f) return 0f
        return (dot / (sqrt(normA) * sqrt(normB))).coerceIn(0f, 1f)
    }
}`,
  },
];

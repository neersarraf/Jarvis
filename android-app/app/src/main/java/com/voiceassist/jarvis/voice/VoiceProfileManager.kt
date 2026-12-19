package com.voiceassist.jarvis.voice

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.Voice
import java.util.Locale

enum class VoiceGender(val id: String) {
    MALE("male"),
    FEMALE("female");

    companion object {
        fun fromId(value: String?): VoiceGender =
            if (value.equals("female", ignoreCase = true)) FEMALE else MALE
    }
}

enum class SoundCue {
    WAKE,
    CONFIRM,
    ERROR
}

data class VoiceProfileConfig(
    val greetingPrefix: String = "Yes Boss",
    val gender: VoiceGender = VoiceGender.MALE,
    val speechLocaleTag: String = "en-IN",
    val soundEffectsEnabled: Boolean = true,
    val ownerOnlyVoiceLock: Boolean = false,
    val voiceMatchThreshold: Float = SpeakerVoiceVerifier.DEFAULT_THRESHOLD,
    val sim1Name: String = "Personal",
    val sim2Name: String = "Office",
    val wakeWordEnabled: Boolean = true,
    val offlineAudioWakeEnabled: Boolean = true,
    val floatingOverlayEnabled: Boolean = true,
    val hdNaturalVoicePreferred: Boolean = true,
    val hybridCloudUrl: String = VoiceProfileManager.DEFAULT_CLOUD_URL,
    val hybridCloudEnabled: Boolean = true,
    val drivingAutoAnnounceEnabled: Boolean = true,
    val aiDepthMode: String = "auto",
    val aiPersona: String = "companion",
    val expressiveVoiceEnabled: Boolean = true
)

class VoiceProfileManager(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val mainHandler = Handler(Looper.getMainLooper())

    fun load(): VoiceProfileConfig {
        val rawGreeting = prefs.getString(KEY_GREETING, DEFAULT_GREETING)?.trim().orEmpty()
        val rawLocale = prefs.getString(KEY_LOCALE, DEFAULT_LOCALE)?.trim().orEmpty()
        val rawSim1 = prefs.getString(KEY_SIM1_NAME, DEFAULT_SIM1)?.trim().orEmpty()
        val rawSim2 = prefs.getString(KEY_SIM2_NAME, DEFAULT_SIM2)?.trim().orEmpty()
        val rawCloudUrl = prefs.getString(KEY_CLOUD_URL, DEFAULT_CLOUD_URL)?.trim().orEmpty()
        return VoiceProfileConfig(
            greetingPrefix = rawGreeting.ifBlank { DEFAULT_GREETING },
            gender = VoiceGender.fromId(prefs.getString(KEY_GENDER, VoiceGender.MALE.id)),
            speechLocaleTag = rawLocale.ifBlank { DEFAULT_LOCALE },
            soundEffectsEnabled = prefs.getBoolean(KEY_SOUND_FX, true),
            ownerOnlyVoiceLock = prefs.getBoolean(KEY_OWNER_LOCK, false),
            voiceMatchThreshold = prefs.getFloat(KEY_VOICE_THRESHOLD, SpeakerVoiceVerifier.DEFAULT_THRESHOLD).coerceIn(0.60f, 0.90f),
            sim1Name = rawSim1.ifBlank { DEFAULT_SIM1 },
            sim2Name = rawSim2.ifBlank { DEFAULT_SIM2 },
            wakeWordEnabled = prefs.getBoolean(KEY_WAKE_WORD, true),
            offlineAudioWakeEnabled = prefs.getBoolean(KEY_OFFLINE_AUDIO_WAKE, true),
            floatingOverlayEnabled = prefs.getBoolean(KEY_FLOATING_OVERLAY, true),
            hdNaturalVoicePreferred = prefs.getBoolean(KEY_HD_NATURAL_VOICE, true),
            hybridCloudUrl = rawCloudUrl.ifBlank { DEFAULT_CLOUD_URL },
            hybridCloudEnabled = prefs.getBoolean(KEY_CLOUD_ENABLED, true),
            drivingAutoAnnounceEnabled = prefs.getBoolean(KEY_DRIVING_ANNOUNCE, true),
            aiDepthMode = prefs.getString(KEY_AI_DEPTH, "auto")?.trim()?.ifBlank { "auto" } ?: "auto",
            aiPersona = prefs.getString(KEY_AI_PERSONA, "companion")?.trim()?.ifBlank { "companion" } ?: "companion",
            expressiveVoiceEnabled = prefs.getBoolean(KEY_EXPRESSIVE_VOICE, true)
        )
    }

    fun save(config: VoiceProfileConfig) {
        val cleanedGreeting = config.greetingPrefix.trim().ifBlank { DEFAULT_GREETING }
        val cleanedLocale = config.speechLocaleTag.trim().ifBlank { DEFAULT_LOCALE }
        val cleanedSim1 = config.sim1Name.trim().ifBlank { DEFAULT_SIM1 }
        val cleanedSim2 = config.sim2Name.trim().ifBlank { DEFAULT_SIM2 }
        val cleanedCloudUrl = config.hybridCloudUrl.trim().ifBlank { DEFAULT_CLOUD_URL }
        prefs.edit()
            .putString(KEY_GREETING, cleanedGreeting)
            .putString(KEY_GENDER, config.gender.id)
            .putString(KEY_LOCALE, cleanedLocale)
            .putBoolean(KEY_SOUND_FX, config.soundEffectsEnabled)
            .putBoolean(KEY_OWNER_LOCK, config.ownerOnlyVoiceLock)
            .putFloat(KEY_VOICE_THRESHOLD, config.voiceMatchThreshold.coerceIn(0.60f, 0.90f))
            .putString(KEY_SIM1_NAME, cleanedSim1)
            .putString(KEY_SIM2_NAME, cleanedSim2)
            .putBoolean(KEY_WAKE_WORD, config.wakeWordEnabled)
            .putBoolean(KEY_OFFLINE_AUDIO_WAKE, config.offlineAudioWakeEnabled)
            .putBoolean(KEY_FLOATING_OVERLAY, config.floatingOverlayEnabled)
            .putBoolean(KEY_HD_NATURAL_VOICE, config.hdNaturalVoicePreferred)
            .putString(KEY_CLOUD_URL, cleanedCloudUrl)
            .putBoolean(KEY_CLOUD_ENABLED, config.hybridCloudEnabled)
            .putBoolean(KEY_DRIVING_ANNOUNCE, config.drivingAutoAnnounceEnabled)
            .putString(KEY_AI_DEPTH, config.aiDepthMode.trim().ifBlank { "auto" })
            .putString(KEY_AI_PERSONA, config.aiPersona.trim().ifBlank { "companion" })
            .putBoolean(KEY_EXPRESSIVE_VOICE, config.expressiveVoiceEnabled)
            .apply()
    }

    fun assistantDisplayName(): String =
        if (load().gender == VoiceGender.FEMALE) "Friday" else "Jarvis"

    fun formatReply(body: String): String {
        val trimmedBody = body.trim()
        val prefix = load().greetingPrefix.trim()
        if (trimmedBody.isEmpty()) return prefix
        if (prefix.isEmpty()) return trimmedBody
        return if (trimmedBody.startsWith(prefix, ignoreCase = true)) {
            trimmedBody
        } else {
            "$prefix, $trimmedBody"
        }
    }

    fun applyToTts(tts: TextToSpeech) {
        val config = load()
        val preferredLocale = Locale.forLanguageTag(config.speechLocaleTag)
        val langResult = tts.setLanguage(preferredLocale)
        if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
            val fallback = Locale("en", "IN")
            val fbRes = tts.setLanguage(fallback)
            if (fbRes == TextToSpeech.LANG_MISSING_DATA || fbRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.US)
            }
        }

        val targetLang = preferredLocale.language.ifBlank { "en" }
        val targetCountry = preferredLocale.country
        val allVoices = tts.voices?.toList().orEmpty()
        val langVoices = allVoices.filter { it.locale.language.equals(targetLang, ignoreCase = true) }
            .ifEmpty { allVoices.filter { it.locale.language == "en" } }

        val rankedVoice = langVoices.maxByOrNull { voice ->
            scoreVoiceNaturalness(voice, config.gender, targetCountry, config.hdNaturalVoicePreferred)
        }

        val matchedGenderExplicitly = rankedVoice != null &&
            matchesGenderHints(rankedVoice.name.lowercase(Locale.ROOT), config.gender)

        if (rankedVoice != null) {
            tts.voice = rankedVoice
        }

        // Avoid robotic pitch distortion when a native Male/Female neural voice is already selected.
        val naturalPitch = when {
            matchedGenderExplicitly && config.gender == VoiceGender.MALE -> 0.98f
            matchedGenderExplicitly && config.gender == VoiceGender.FEMALE -> 1.02f
            config.gender == VoiceGender.MALE -> 0.94f
            else -> 1.07f
        }
        tts.setPitch(naturalPitch)
        tts.setSpeechRate(0.98f)
    }

    private fun scoreVoiceNaturalness(
        voice: Voice,
        gender: VoiceGender,
        targetCountry: String,
        preferHdNeural: Boolean
    ): Int {
        val lower = voice.name.lowercase(Locale.ROOT)
        var score = 0

        if (targetCountry.isNotBlank() && voice.locale.country.equals(targetCountry, ignoreCase = true)) {
            score += 30
        }
        if (matchesGenderHints(lower, gender)) {
            score += 50
        } else if (matchesGenderHints(lower, if (gender == VoiceGender.MALE) VoiceGender.FEMALE else VoiceGender.MALE)) {
            score -= 45
        }

        // Prioritize studio/neural voices over robotic compact voices
        if (voice.quality >= Voice.QUALITY_VERY_HIGH) score += 35
        else if (voice.quality >= Voice.QUALITY_HIGH) score += 25
        else if (voice.quality <= Voice.QUALITY_LOW) score -= 25

        val isNeuralOrNetwork =
            lower.contains("network") || lower.contains("neural") || lower.contains("wavenet") || lower.contains("-x-")
        if (preferHdNeural) {
            if (isNeuralOrNetwork) score += 28
            if (voice.isNetworkConnectionRequired) score += 12
        } else {
            // Offline fast mode prefers local high-quality voices
            if (!voice.isNetworkConnectionRequired) score += 24
        }

        return score
    }

    private fun matchesGenderHints(lowerName: String, gender: VoiceGender): Boolean {
        return when (gender) {
            VoiceGender.MALE ->
                lowerName.contains("male") ||
                    lowerName.contains("-ene-") ||
                    lowerName.contains("-enc-") ||
                    lowerName.contains("-end-") ||
                    lowerName.contains("-hid-") ||
                    lowerName.contains("-hie-") ||
                    lowerName.contains("iod") ||
                    lowerName.contains("-tpd-") ||
                    lowerName.contains("-iom-")
            VoiceGender.FEMALE ->
                lowerName.contains("female") ||
                    lowerName.contains("-ena-") ||
                    lowerName.contains("-enb-") ||
                    lowerName.contains("-ahp-") ||
                    lowerName.contains("-hia-") ||
                    lowerName.contains("-hic-") ||
                    lowerName.contains("-cfn-") ||
                    lowerName.contains("iob") ||
                    lowerName.contains("-tpf-")
        }
    }

    fun playCue(cue: SoundCue) {
        if (!load().soundEffectsEnabled) return
        val toneType = when (cue) {
            SoundCue.WAKE -> ToneGenerator.TONE_PROP_BEEP
            SoundCue.CONFIRM -> ToneGenerator.TONE_PROP_ACK
            SoundCue.ERROR -> ToneGenerator.TONE_PROP_NACK
        }
        val durationMs = 130
        runCatching {
            val generator = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 75)
            generator.startTone(toneType, durationMs)
            mainHandler.postDelayed({
                runCatching { generator.release() }
            }, durationMs + 60L)
        }
    }

    companion object {
        private const val PREFS_NAME = "jarvis_voice_profile"
        private const val KEY_GREETING = "greeting_prefix"
        private const val KEY_GENDER = "voice_gender"
        private const val KEY_LOCALE = "speech_locale"
        private const val KEY_SOUND_FX = "sound_effects_enabled"
        private const val KEY_OWNER_LOCK = "owner_only_voice_lock"
        private const val KEY_VOICE_THRESHOLD = "voice_match_threshold"
        private const val KEY_SIM1_NAME = "sim1_name"
        private const val KEY_SIM2_NAME = "sim2_name"
        private const val KEY_WAKE_WORD = "wake_word_enabled"
        private const val KEY_OFFLINE_AUDIO_WAKE = "offline_audio_wake_enabled"
        private const val KEY_FLOATING_OVERLAY = "floating_overlay_enabled"
        private const val KEY_HD_NATURAL_VOICE = "hd_natural_voice_preferred"
        private const val KEY_CLOUD_URL = "hybrid_cloud_url"
        private const val KEY_CLOUD_ENABLED = "hybrid_cloud_enabled"
        private const val KEY_DRIVING_ANNOUNCE = "driving_auto_announce_enabled"
        private const val KEY_AI_DEPTH = "ai_depth_mode"
        private const val KEY_AI_PERSONA = "ai_persona_mode"
        private const val KEY_EXPRESSIVE_VOICE = "expressive_voice_enabled"
        private const val DEFAULT_GREETING = "Yes Boss"
        private const val DEFAULT_LOCALE = "en-IN"
        private const val DEFAULT_SIM1 = "Personal"
        private const val DEFAULT_SIM2 = "Office"
        const val DEFAULT_CLOUD_URL = "https://ais-pre-r6fijsufylg7s6b5ahq7i5-89368917782.asia-east1.run.app"
    }
}

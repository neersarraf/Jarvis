package com.voiceassist.jarvis.voice

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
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
    val ownerOnlyVoiceLock: Boolean = false
)

class VoiceProfileManager(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val mainHandler = Handler(Looper.getMainLooper())

    fun load(): VoiceProfileConfig {
        val rawGreeting = prefs.getString(KEY_GREETING, DEFAULT_GREETING)?.trim().orEmpty()
        val rawLocale = prefs.getString(KEY_LOCALE, DEFAULT_LOCALE)?.trim().orEmpty()
        return VoiceProfileConfig(
            greetingPrefix = rawGreeting.ifBlank { DEFAULT_GREETING },
            gender = VoiceGender.fromId(prefs.getString(KEY_GENDER, VoiceGender.MALE.id)),
            speechLocaleTag = rawLocale.ifBlank { DEFAULT_LOCALE },
            soundEffectsEnabled = prefs.getBoolean(KEY_SOUND_FX, true),
            ownerOnlyVoiceLock = prefs.getBoolean(KEY_OWNER_LOCK, false)
        )
    }

    fun save(config: VoiceProfileConfig) {
        val cleanedGreeting = config.greetingPrefix.trim().ifBlank { DEFAULT_GREETING }
        val cleanedLocale = config.speechLocaleTag.trim().ifBlank { DEFAULT_LOCALE }
        prefs.edit()
            .putString(KEY_GREETING, cleanedGreeting)
            .putString(KEY_GENDER, config.gender.id)
            .putString(KEY_LOCALE, cleanedLocale)
            .putBoolean(KEY_SOUND_FX, config.soundEffectsEnabled)
            .putBoolean(KEY_OWNER_LOCK, config.ownerOnlyVoiceLock)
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
        val allVoices = tts.voices?.toList().orEmpty()
        val langVoices = allVoices.filter { it.locale.language.equals(targetLang, ignoreCase = true) }
            .ifEmpty { allVoices.filter { it.locale.language == "en" } }

        val matchedVoice = langVoices.firstOrNull { voice ->
            val lower = voice.name.lowercase(Locale.ROOT)
            when (config.gender) {
                VoiceGender.MALE ->
                    lower.contains("male") ||
                        lower.contains("-ene-") ||
                        lower.contains("-enc-") ||
                        lower.contains("-end-") ||
                        lower.contains("-hid-") ||
                        lower.contains("-hie-") ||
                        lower.contains("iod")
                VoiceGender.FEMALE ->
                    lower.contains("female") ||
                        lower.contains("-ena-") ||
                        lower.contains("-enb-") ||
                        lower.contains("-hia-") ||
                        lower.contains("-hic-") ||
                        lower.contains("iob")
            }
        }
        if (matchedVoice != null) {
            tts.voice = matchedVoice
        }

        tts.setPitch(if (config.gender == VoiceGender.MALE) 0.88f else 1.15f)
        tts.setSpeechRate(1.0f)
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
        private const val DEFAULT_GREETING = "Yes Boss"
        private const val DEFAULT_LOCALE = "en-IN"
    }
}

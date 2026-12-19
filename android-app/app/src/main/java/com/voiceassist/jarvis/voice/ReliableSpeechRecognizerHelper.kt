package com.voiceassist.jarvis.voice

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import java.util.Locale

/**
 * Battle-tested Android SpeechRecognizer manager shared by SetupActivity,
 * JarvisWakeForegroundService, and AssistantSession.
 *
 * Solves all real-device Android / MIUI / HyperOS / Samsung / Vivo / Oppo speech issues:
 *  1. Prioritizes SystemDefault SpeechRecognizer whenever the device default isn't our own
 *     AssistantRecognitionService (Android 12-15 OEM ROMs route mic permissions & gain best through it).
 *  2. Automatically cycles through available system recognizers (SystemDefault, Google App,
 *     Google Speech Services, OEM recognizer, On-Device ASR) if one stalls or returns an error.
 *  3. Includes a 2.8s onReadyForSpeech watchdog so hung OEM binder connections fail over instantly.
 *  4. Uses balanced speech timing windows (responsive 1.7s silence end — never hangs for 7+ seconds).
 *  5. Rescues valid partial transcripts when ERROR_NO_MATCH / ERROR_SPEECH_TIMEOUT fires after speech.
 */
object ReliableSpeechRecognizerHelper {

    data class ProviderOption(
        val label: String,
        val component: ComponentName? = null,
        val useOnDeviceApi: Boolean = false
    )

    interface CommandCallback {
        fun onReady() {}
        fun onRmsChanged(level01: Float) {}
        fun onPartial(text: String) {}
        fun onResult(spoken: String)
        fun onFailure(errorCode: Int, reason: String)
    }

    interface WakeCallback {
        fun onReady() {}
        fun onWakeDetected(fullSpoken: String)
        fun onCycleRestart(delayMs: Long)
    }

    /**
     * Checks if Android's system default voice recognition service points to our own package
     * (so we never create a self-loop).
     */
    private fun isSelfDefaultRecognizer(context: Context): Boolean {
        val currentDefault = runCatching {
            Settings.Secure.getString(context.contentResolver, "voice_recognition_service")
        }.getOrNull().orEmpty()
        return currentDefault.contains(context.packageName, ignoreCase = true)
    }

    /**
     * Ordered list of working speech recognition backends on this device,
     * explicitly excluding our own package so we never self-loop.
     */
    fun resolveProviders(context: Context): List<ProviderOption> {
        val result = mutableListOf<ProviderOption>()
        val seen = mutableSetOf<String>()

        // Priority 0 (BEST on Android 11-15): System default SpeechRecognizer proxy,
        // as long as the user hasn't set our own package as the system voice_recognition_service.
        if (SpeechRecognizer.isRecognitionAvailable(context) && !isSelfDefaultRecognizer(context)) {
            result.add(ProviderOption("SystemDefault"))
        }

        val pm = context.packageManager
        val services = runCatching {
            pm.queryIntentServices(Intent("android.speech.RecognitionService"), 0)
        }.getOrDefault(emptyList())

        val externalServices = services.filter {
            val info = it.serviceInfo
            info != null && info.packageName != context.packageName && info.exported
        }

        // Priority 1: Google App classic RecognitionService (best Indian Hinglish / Hindi accuracy)
        externalServices
            .filter { it.serviceInfo.packageName.contains("googlequicksearchbox") }
            .sortedBy { if (it.serviceInfo.name.contains("GoogleRecognitionService", ignoreCase = true)) 0 else 1 }
            .forEach { info ->
                val cn = ComponentName(info.serviceInfo.packageName, info.serviceInfo.name)
                if (seen.add(cn.flattenToShortString())) {
                    result.add(ProviderOption("GoogleApp-ASR", component = cn))
                }
            }

        // Priority 2: Google Speech Recognition & Synthesis (com.google.android.tts)
        externalServices
            .filter { it.serviceInfo.packageName.contains("google.android.tts") }
            .forEach { info ->
                val cn = ComponentName(info.serviceInfo.packageName, info.serviceInfo.name)
                if (seen.add(cn.flattenToShortString())) {
                    result.add(ProviderOption("GoogleTTS-ASR", component = cn))
                }
            }

        // Priority 3: Any other exported external OEM RecognitionService (Samsung, Xiaomi, etc.)
        externalServices.forEach { info ->
            val cn = ComponentName(info.serviceInfo.packageName, info.serviceInfo.name)
            if (seen.add(cn.flattenToShortString())) {
                result.add(ProviderOption(info.serviceInfo.packageName, component = cn))
            }
        }

        // Priority 4: Android 12+ On-Device SpeechRecognizer (fallback when offline or cloud ASR fails)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val onDeviceOk = runCatching {
                SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
            }.getOrDefault(false)
            if (onDeviceOk) {
                result.add(ProviderOption("OnDevice-ASR", useOnDeviceApi = true))
            }
        }

        // Priority 5: System default fallback if nothing else was found
        if (result.isEmpty() && SpeechRecognizer.isRecognitionAvailable(context)) {
            result.add(ProviderOption("SystemDefault"))
        }

        return result
    }

    fun createRecognizer(context: Context, provider: ProviderOption): SpeechRecognizer? {
        return runCatching {
            when {
                provider.useOnDeviceApi && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
                    SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                }
                provider.component != null -> {
                    SpeechRecognizer.createSpeechRecognizer(context, provider.component)
                }
                else -> {
                    SpeechRecognizer.createSpeechRecognizer(context)
                }
            }
        }.getOrNull()
    }

    fun isNetworkAvailable(context: Context): Boolean {
        return runCatching {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
            val net = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(net) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        }.getOrDefault(false)
    }

    fun buildListenIntent(
        context: Context,
        localeTag: String,
        forCommand: Boolean,
        preferOffline: Boolean = false
    ): Intent {
        val safeLocale = localeTag.ifBlank { "en-IN" }
        return Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, safeLocale)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, safeLocale)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 7)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                putStringArrayListExtra(
                    RecognizerIntent.EXTRA_BIASING_STRINGS,
                    arrayListOf(
                        "Hey Jarvis", "Jarvis", "Friday", "Yes Boss",
                        "WhatsApp", "YouTube", "Torch", "Alarm", "Reminder",
                        "Translate", "Camera Vision", "Kharcha", "Habit", "DND", "Live Call"
                    )
                )
            }
            // Only request offline recognition when genuinely offline (many phones lack offline hi-IN/en-IN packs)
            if (preferOffline && !isNetworkAvailable(context)) {
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            }
            if (forCommand) {
                // Responsive natural speech timing — waits for user to speak, stops cleanly 1.7s after finishing
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 2200L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1700L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1350L)
            } else {
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 1800L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1100L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 900L)
            }
        }
    }

    /**
     * Picks the clearest transcript across N-best recognition candidates (helps Indian Hinglish & noisy speech).
     */
    fun pickBestCandidate(candidates: List<String>, fallbackPartial: String): String {
        val clean = candidates.map { it.trim() }.filter { it.isNotBlank() }
        if (clean.isEmpty()) return fallbackPartial.trim()
        if (clean.size == 1) return clean.first()
        val keywords = listOf(
            "jarvis", "friday", "whatsapp", "call", "alarm", "reminder", "torch",
            "youtube", "song", "gaana", "translate", "camera", "kharcha", "rupaye",
            "yaad", "message", "mail", "email", "dnd", "brightness", "volume"
        )
        return clean.maxByOrNull { candidate ->
            val lower = candidate.lowercase(Locale.ROOT)
            var score = 0
            if (candidate == clean.first()) score += 12
            if (keywords.any { lower.contains(it) }) score += 10
            score += (candidate.split(Regex("\\s+")).size.coerceAtMost(12))
            score
        } ?: clean.first()
    }

    /**
     * Checks if recognized text contains "Hey Jarvis" / "हे जर्विस" / "हे जार्विस" / "Hey Friday"
     * including common Hindi/Indian-English ASR phonetic variations.
     */
    fun containsWakePhrase(text: String, assistantName: String): Boolean {
        val lower = text.lowercase(Locale.ROOT).trim()
        if (lower.isEmpty()) return false
        val assistant = assistantName.lowercase(Locale.ROOT).trim()

        val directTokens = listOf(
            "jarvis", "jarvish", "jarves", "jarviz", "jarvs", "charvis", "garvis", "javis",
            "friday",
            "जार्विस", "जर्विस", "जारविस", "जरविस", "जार्विश", "जर्विस", "जार्विस", "फ्राइडे"
        )
        if (directTokens.any { lower.contains(it) }) return true
        if (assistant.isNotBlank() && lower.contains(assistant)) return true

        // Common Google ASR mishearings of "Hey Jarvis" in noisy environments
        return Regex("\\b(hey|hi|ok|okay|hello|suno|sun|हे|हाय|ओके)\\s+(service|travis|javid|javed|jarvis|jarvish|friday|जर्विस|जार्विस)\\b")
            .containsMatchIn(lower)
    }

    fun isPureWakePhrase(text: String, assistantName: String): Boolean {
        val lower = text.lowercase(Locale.ROOT).trim()
        val stripped = stripWakePhrase(lower, assistantName)
        return containsWakePhrase(lower, assistantName) && stripped.isBlank()
    }

    fun stripWakePhrase(text: String, assistantName: String): String {
        val assistantEsc = Regex.escape(assistantName.lowercase(Locale.ROOT).trim())
        val wakeRegex = Regex(
            "^(?:hey\\s+|hi\\s+|ok\\s+|okay\\s+|hello\\s+|suno\\s+|sun\\s+|हे\\s+|हाय\\s+|ओके\\s+|सुनो\\s+)?" +
                "(?:jarvis|jarvish|jarves|jarviz|jarvs|charvis|garvis|javis|service|travis|friday|जार्विस|जर्विस|जारविस|जरविस|जार्विश|फ्राइडे|$assistantEsc)" +
                "[,!?.\\s]*",
            RegexOption.IGNORE_CASE
        )
        return text.trim().replace(wakeRegex, "").trim()
    }

    /**
     * Stateful controller for one command-listening session with automatic provider failover,
     * binder-stall watchdog, early-error silent retry, and partial-transcript rescue.
     */
    class CommandSession(
        private val context: Context,
        private val localeTag: String,
        private val callback: CommandCallback
    ) {
        private val mainHandler = Handler(Looper.getMainLooper())
        private val providers = resolveProviders(context)
        private var currentRecognizer: SpeechRecognizer? = null
        private var cancelled = false
        private var finished = false
        private var attempt = 0
        private var startedAtMs = 0L
        private var readyFired = false
        private var heardSpeech = false
        private var lastPartial = ""
        private var readyWatchdog: Runnable? = null

        fun start() {
            cancelled = false
            finished = false
            attempt = 0
            if (providers.isEmpty()) {
                callback.onFailure(SpeechRecognizer.ERROR_CLIENT, "Voice recognizer is phone me available nahi hai.")
                return
            }
            launchAttempt()
        }

        fun cancel() {
            cancelled = true
            finished = true
            clearWatchdog()
            mainHandler.removeCallbacksAndMessages(null)
            destroyCurrent()
        }

        private fun clearWatchdog() {
            readyWatchdog?.let { mainHandler.removeCallbacks(it) }
            readyWatchdog = null
        }

        private fun destroyCurrent() {
            clearWatchdog()
            runCatching { currentRecognizer?.cancel() }
            runCatching { currentRecognizer?.destroy() }
            currentRecognizer = null
        }

        private fun launchAttempt() {
            if (cancelled || finished) return
            destroyCurrent()

            val provider = providers[attempt % providers.size]
            val sr = createRecognizer(context, provider)
            if (sr == null) {
                if (attempt + 1 < providers.size) {
                    attempt++
                    mainHandler.postDelayed({ launchAttempt() }, 200L)
                } else {
                    finished = true
                    callback.onFailure(SpeechRecognizer.ERROR_CLIENT, "Microphone start nahi ho paaya.")
                }
                return
            }

            currentRecognizer = sr
            startedAtMs = System.currentTimeMillis()
            readyFired = false
            heardSpeech = false
            lastPartial = ""

            val preferOffline = provider.useOnDeviceApi
            val intent = buildListenIntent(
                context = context,
                localeTag = localeTag,
                forCommand = true,
                preferOffline = preferOffline
            )

            // Watchdog: if a provider hangs and never fires onReadyForSpeech within 2.8s, fail over!
            val watchdog = Runnable {
                if (!cancelled && !finished && !readyFired) {
                    destroyCurrent()
                    handleSoftRetry(SpeechRecognizer.ERROR_CLIENT)
                }
            }
            readyWatchdog = watchdog
            mainHandler.postDelayed(watchdog, 2800L)

            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    if (cancelled || finished) return
                    readyFired = true
                    clearWatchdog()
                    startedAtMs = System.currentTimeMillis()
                    callback.onReady()
                }

                override fun onBeginningOfSpeech() {
                    readyFired = true
                    clearWatchdog()
                    heardSpeech = true
                }

                override fun onRmsChanged(rmsdB: Float) {
                    if (cancelled || finished) return
                    val level = ((rmsdB + 2f) / 12f).coerceIn(0.05f, 1f)
                    if (rmsdB > 2.5f) {
                        readyFired = true
                        clearWatchdog()
                    }
                    callback.onRmsChanged(level)
                }

                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}

                override fun onPartialResults(partialResults: Bundle?) {
                    if (cancelled || finished) return
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    if (partial.isNotBlank()) {
                        readyFired = true
                        clearWatchdog()
                        heardSpeech = true
                        lastPartial = partial
                        callback.onPartial(partial)
                    }
                }

                override fun onResults(results: Bundle?) {
                    if (cancelled || finished) return
                    val candidates = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        .orEmpty()
                    val best = pickBestCandidate(candidates, lastPartial)
                    destroyCurrent()
                    if (best.isNotBlank()) {
                        finished = true
                        callback.onResult(best)
                    } else {
                        handleSoftRetry(SpeechRecognizer.ERROR_NO_MATCH)
                    }
                }

                override fun onError(error: Int) {
                    if (cancelled || finished) return
                    destroyCurrent()

                    // 1. Partial-result rescue: user DID speak and we already captured clear text!
                    if (lastPartial.isNotBlank() &&
                        (error == SpeechRecognizer.ERROR_NO_MATCH ||
                            error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ||
                            error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT)
                    ) {
                        finished = true
                        callback.onResult(lastPartial.trim())
                        return
                    }

                    handleSoftRetry(error)
                }
            })

            runCatching {
                sr.startListening(intent)
            }.onFailure {
                handleSoftRetry(SpeechRecognizer.ERROR_CLIENT)
            }
        }

        private fun handleSoftRetry(error: Int) {
            if (cancelled || finished) return
            val elapsedMs = System.currentTimeMillis() - startedAtMs
            val maxAttempts = providers.size.coerceIn(2, 4)

            val isImmediateHardwareOrClientGlitch =
                error == SpeechRecognizer.ERROR_CLIENT ||
                    error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY ||
                    error == SpeechRecognizer.ERROR_AUDIO ||
                    error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ||
                    error == SpeechRecognizer.ERROR_SERVER ||
                    error == SpeechRecognizer.ERROR_NETWORK ||
                    error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ||
                    error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ||
                    elapsedMs < 1600L

            // Automatically retry on the next provider if the recognizer glitched early or user hadn't spoken yet
            if (attempt + 1 < maxAttempts && (isImmediateHardwareOrClientGlitch || !heardSpeech)) {
                attempt++
                val delayMs = when (error) {
                    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> 450L
                    SpeechRecognizer.ERROR_AUDIO -> 380L
                    else -> 260L
                }
                mainHandler.postDelayed({ launchAttempt() }, delayMs)
                return
            }

            finished = true
            val msg = when (error) {
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                    "Koi clear awaaz sunai nahi di. Mic ke paas boliye ya Google Mic try karein."
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                    "Network slow hai. Offline commands ya dobara try karein."
                SpeechRecognizer.ERROR_AUDIO ->
                    "Mic kisi aur app me busy hai. Dobara tap karein."
                else ->
                    "Mic provider error (code $error) — Google Voice fallback khol raha hoon."
            }
            callback.onFailure(error, msg)
        }
    }

    /**
     * Single-cycle wake-word SpeechRecognizer listener (used as fallback when 3 voice samples
     * aren't enrolled yet, or when Offline Audio Wake is toggled off).
     */
    class WakeCycle(
        private val context: Context,
        private val localeTag: String,
        private val assistantName: String,
        private val callback: WakeCallback
    ) {
        private val providers = resolveProviders(context)
        private var currentRecognizer: SpeechRecognizer? = null
        private var providerIdx = 0
        private var handled = false
        private var cancelled = false

        fun start(providerIndex: Int = 0) {
            cancelled = false
            handled = false
            providerIdx = providerIndex
            destroyCurrent()
            if (providers.isEmpty()) {
                callback.onCycleRestart(2000L)
                return
            }

            val provider = providers[providerIdx % providers.size]
            val sr = createRecognizer(context, provider)
            if (sr == null) {
                callback.onCycleRestart(1000L)
                return
            }
            currentRecognizer = sr

            val intent = buildListenIntent(
                context = context,
                localeTag = localeTag,
                forCommand = false,
                preferOffline = provider.useOnDeviceApi
            )

            sr.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {
                    if (!cancelled) callback.onReady()
                }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}

                override fun onPartialResults(partialResults: Bundle?) {
                    if (cancelled || handled) return
                    val partial = partialResults
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                        .orEmpty()
                    if (isPureWakePhrase(partial, assistantName)) {
                        handled = true
                        destroyCurrent()
                        callback.onWakeDetected(partial)
                    }
                }

                override fun onResults(results: Bundle?) {
                    if (cancelled || handled) return
                    val candidates = results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        .orEmpty()
                    val matched = candidates.firstOrNull { containsWakePhrase(it, assistantName) }
                    destroyCurrent()
                    if (matched != null) {
                        handled = true
                        callback.onWakeDetected(matched)
                    } else {
                        callback.onCycleRestart(300L)
                    }
                }

                override fun onError(error: Int) {
                    if (cancelled || handled) return
                    destroyCurrent()
                    val delay = when (error) {
                        SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> 1200L
                        SpeechRecognizer.ERROR_CLIENT,
                        SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> 900L
                        else -> 450L
                    }
                    callback.onCycleRestart(delay)
                }
            })

            runCatching {
                sr.startListening(intent)
            }.onFailure {
                destroyCurrent()
                callback.onCycleRestart(1000L)
            }
        }

        fun cancel() {
            cancelled = true
            handled = true
            destroyCurrent()
        }

        private fun destroyCurrent() {
            runCatching { currentRecognizer?.cancel() }
            runCatching { currentRecognizer?.destroy() }
            currentRecognizer = null
        }
    }
}

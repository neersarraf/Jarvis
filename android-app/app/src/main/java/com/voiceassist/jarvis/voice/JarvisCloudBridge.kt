package com.voiceassist.jarvis.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

data class CloudSearchResponse(
    val spokenReply: String,
    val sources: List<Pair<String, String>>
)

data class CloudTranslationResponse(
    val translatedText: String,
    val pronunciationHint: String,
    val targetLanguage: String,
    val targetLocaleTag: String
)

data class AiPlannedAction(
    val type: String,
    val target: String = "",
    val message: String = "",
    val subject: String = "",
    val appName: String = "",
    val query: String = "",
    val mood: String = "",
    val source: String = "auto",
    val enabled: Boolean? = null,
    val mode: String = "",
    val percent: Int? = null,
    val amount: Double? = null,
    val delayMinutes: Int? = null,
    val hour24: Int? = null,
    val minute: Int? = null,
    val seconds: Int? = null,
    val label: String = "",
    val category: String = "",
    val panel: String = "",
    val frontCamera: Boolean = false,
    val speakerphone: Boolean = false,
    val simHint: String = "",
    val platform: String = "",
    val nearby: Boolean = false,
    val routine: String = "",
    val targetLanguage: String = ""
)

data class AiBrainResponse(
    val mode: String,
    val spokenReply: String,
    val statusBadge: String,
    val needsLiveSearch: Boolean,
    val needsFollowUpMic: Boolean,
    val quickReplies: List<String>,
    val actions: List<AiPlannedAction>,
    val sources: List<Pair<String, String>>
)

/**
 * Hybrid online bridge connecting the Android APK to the Jarvis server for:
 *  1) Online AI Brain (/api/assistant/understand) — natural Hinglish/English common-sense understanding, multi-action execution & live search grounding
 *  2) Live Weather / Real-Time Google Search Grounding (/api/assistant/search)
 *  3) YouTube Direct Watch URL Resolution (/api/assistant/youtube-resolve)
 *  4) Realistic Male / Female Human HD Neural Voice (/api/assistant/tts) with local WAV cache
 * Automatically returns null/false when offline so the APK falls back seamlessly to local offline execution & TTS.
 */
class JarvisCloudBridge(private val context: Context) {

    private var activePlayer: MediaPlayer? = null
    private val cacheDir = File(context.cacheDir, "jarvis_hd_tts").apply { mkdirs() }

    suspend fun understandWithAi(
        baseUrl: String,
        utterance: String,
        assistantName: String,
        greetingPrefix: String,
        gender: VoiceGender,
        locale: String,
        recentTurns: List<Pair<String, String>>,
        deviceSnapshot: JSONObject
    ): AiBrainResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || utterance.isBlank()) {
            return@withContext null
        }

        runCatching {
            val conn = (URL("$cleanBase/api/assistant/understand").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 2500
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }

            val turnsArray = JSONArray()
            for ((u, r) in recentTurns.takeLast(8)) {
                turnsArray.put(JSONObject().apply {
                    put("utterance", u.take(180))
                    put("reply", r.take(240))
                })
            }

            val payload = JSONObject().apply {
                put("utterance", utterance.take(500))
                put("assistantName", assistantName)
                put("greetingPrefix", greetingPrefix)
                put("greetingMode", if (greetingPrefix.isBlank()) "off" else "always")
                put("gender", gender.id)
                put("locale", locale)
                put("recentTurns", turnsArray)
                put("deviceSnapshot", deviceSnapshot)
            }

            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }

            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext null
            }

            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()

            val root = JSONObject(body)
            if (!root.optBoolean("ok", false)) return@withContext null
            val plan = root.optJSONObject("plan") ?: return@withContext null
            val spokenReply = plan.optString("spokenReply").trim()
            if (spokenReply.isBlank()) return@withContext null

            val quickReplies = mutableListOf<String>()
            val qrArr = plan.optJSONArray("quickReplies")
            if (qrArr != null) {
                for (i in 0 until qrArr.length()) {
                    val q = qrArr.optString(i).trim()
                    if (q.isNotBlank()) quickReplies.add(q)
                }
            }

            val sources = mutableListOf<Pair<String, String>>()
            val srcArr = plan.optJSONArray("sources")
            if (srcArr != null) {
                for (i in 0 until srcArr.length()) {
                    val item = srcArr.optJSONObject(i) ?: continue
                    val title = item.optString("title").trim()
                    val url = item.optString("url").trim()
                    if (title.isNotBlank() && url.isNotBlank()) {
                        sources.add(title to url)
                    }
                }
            }

            val actions = mutableListOf<AiPlannedAction>()
            val actArr = plan.optJSONArray("actions")
            if (actArr != null) {
                for (i in 0 until actArr.length()) {
                    val a = actArr.optJSONObject(i) ?: continue
                    val type = a.optString("type").trim()
                    if (type.isBlank()) continue
                    actions.add(
                        AiPlannedAction(
                            type = type,
                            target = a.optString("target").trim(),
                            message = a.optString("message").trim(),
                            subject = a.optString("subject").trim(),
                            appName = a.optString("appName").trim(),
                            query = a.optString("query").trim(),
                            mood = a.optString("mood").trim(),
                            source = a.optString("source", "auto").trim().ifBlank { "auto" },
                            enabled = if (a.has("enabled") && !a.isNull("enabled")) a.optBoolean("enabled") else null,
                            mode = a.optString("mode").trim(),
                            percent = if (a.has("percent") && !a.isNull("percent")) a.optInt("percent") else null,
                            amount = if (a.has("amount") && !a.isNull("amount")) a.optDouble("amount") else null,
                            delayMinutes = if (a.has("delayMinutes") && !a.isNull("delayMinutes")) a.optInt("delayMinutes") else null,
                            hour24 = if (a.has("hour24") && !a.isNull("hour24")) a.optInt("hour24") else null,
                            minute = if (a.has("minute") && !a.isNull("minute")) a.optInt("minute") else null,
                            seconds = if (a.has("seconds") && !a.isNull("seconds")) a.optInt("seconds") else null,
                            label = a.optString("label").trim(),
                            category = a.optString("category").trim(),
                            panel = a.optString("panel").trim(),
                            frontCamera = a.optBoolean("frontCamera", false),
                            speakerphone = a.optBoolean("speakerphone", false),
                            simHint = a.optString("simHint").trim(),
                            platform = a.optString("platform").trim(),
                            nearby = a.optBoolean("nearby", false),
                            routine = a.optString("routine").trim(),
                            targetLanguage = a.optString("targetLanguage").trim()
                        )
                    )
                }
            }

            AiBrainResponse(
                mode = plan.optString("mode", "conversation").trim(),
                spokenReply = spokenReply,
                statusBadge = plan.optString("statusBadge", "AI · Assistant").trim(),
                needsLiveSearch = plan.optBoolean("needsLiveSearch", false),
                needsFollowUpMic = plan.optBoolean("needsFollowUpMic", false),
                quickReplies = quickReplies.take(3),
                actions = actions.take(3),
                sources = sources.take(4)
            )
        }.getOrNull()
    }

    suspend fun analyzePhotoWithVision(
        baseUrl: String,
        imageBase64: String,
        mimeType: String,
        prompt: String,
        assistantName: String,
        locale: String
    ): String? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || imageBase64.isBlank()) {
            return@withContext null
        }

        runCatching {
            val conn = (URL("$cleanBase/api/assistant/vision").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 3000
                readTimeout = 15000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("imageBase64", imageBase64)
                put("mimeType", mimeType)
                put("prompt", prompt.take(320))
                put("assistantName", assistantName)
                put("locale", locale)
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext null
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()
            JSONObject(body).optString("answer").trim().ifBlank { null }
        }.getOrNull()
    }

    suspend fun translateLive(
        baseUrl: String,
        text: String,
        targetLanguage: String,
        sourceLanguage: String = "auto"
    ): CloudTranslationResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || text.isBlank()) {
            return@withContext null
        }

        runCatching {
            val conn = (URL("$cleanBase/api/assistant/translate").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 2500
                readTimeout = 9000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("text", text.take(500))
                put("targetLanguage", targetLanguage.take(48))
                put("sourceLanguage", sourceLanguage.take(48))
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext null
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()
            val json = JSONObject(body)
            val translated = json.optString("translatedText").trim()
            if (translated.isBlank()) return@withContext null
            CloudTranslationResponse(
                translatedText = translated,
                pronunciationHint = json.optString("pronunciationHint").trim(),
                targetLanguage = json.optString("targetLanguage", targetLanguage).trim(),
                targetLocaleTag = json.optString("targetLocaleTag", "en-US").trim()
            )
        }.getOrNull()
    }

    suspend fun searchLive(
        baseUrl: String,
        query: String,
        assistantName: String,
        locale: String
    ): CloudSearchResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://")) return@withContext null

        runCatching {
            val conn = (URL("$cleanBase/api/assistant/search").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 2000
                readTimeout = 9000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("query", query)
                put("assistantName", assistantName)
                put("locale", locale)
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }

            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext null
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()

            val json = JSONObject(body)
            val reply = json.optString("answer").ifBlank { json.optString("spokenReply") }.trim()
            if (reply.isBlank()) return@withContext null

            val sourcesArr = json.optJSONArray("sources")
            val sources = mutableListOf<Pair<String, String>>()
            if (sourcesArr != null) {
                for (i in 0 until sourcesArr.length()) {
                    val item = sourcesArr.optJSONObject(i) ?: continue
                    val title = item.optString("title")
                    val url = item.optString("url")
                    if (title.isNotBlank() && url.isNotBlank()) {
                        sources.add(title to url)
                    }
                }
            }
            CloudSearchResponse(spokenReply = reply, sources = sources)
        }.getOrNull()
    }

    suspend fun resolveYoutubeVideoUrl(
        baseUrl: String,
        query: String
    ): String? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || query.isBlank()) {
            return@withContext null
        }

        runCatching {
            val conn = (URL("$cleanBase/api/assistant/youtube-resolve").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 2000
                readTimeout = 5000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply { put("query", query.trim().take(120)) }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }

            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext null
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()
            val url = JSONObject(body).optString("watchUrl").trim()
            if (url.startsWith("https://www.youtube.com/watch?v=")) url else null
        }.getOrNull()
    }

    suspend fun speakWithHdVoice(
        baseUrl: String,
        text: String,
        gender: VoiceGender,
        locale: String,
        onComplete: (() -> Unit)? = null
    ): Boolean {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || text.isBlank()) {
            return false
        }

        val wavFile = withContext(Dispatchers.IO) {
            fetchOrCacheWav(cleanBase, text, gender, locale)
        } ?: return false

        return withContext(Dispatchers.Main) {
            var created: MediaPlayer? = null
            val completedOnce = AtomicBoolean(false)
            fun finishOnce() {
                if (completedOnce.compareAndSet(false, true)) {
                    onComplete?.invoke()
                }
            }
            runCatching {
                stopPlayback()
                val player = MediaPlayer().apply {
                    created = this
                    setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_ASSISTANT)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    setDataSource(wavFile.absolutePath)
                    setOnCompletionListener {
                        stopPlayback()
                        finishOnce()
                    }
                    setOnErrorListener { _, _, _ ->
                        stopPlayback()
                        finishOnce()
                        true
                    }
                    prepare()
                    start()
                }
                activePlayer = player
                true
            }.getOrElse {
                runCatching { created?.release() }
                activePlayer = null
                false
            }
        }
    }

    fun stopPlayback() {
        runCatching {
            activePlayer?.stop()
            activePlayer?.release()
        }
        activePlayer = null
    }

    private fun fetchOrCacheWav(
        cleanBase: String,
        text: String,
        gender: VoiceGender,
        locale: String
    ): File? {
        val key = sha1Hex("${gender.id}|$locale|${text.trim()}")
        val cached = File(cacheDir, "$key.wav")
        if (cached.exists() && cached.length() > 200) {
            return cached
        }

        return runCatching {
            val presetId = if (gender == VoiceGender.FEMALE) "female_ananya" else "male_aarav"
            val conn = (URL("$cleanBase/api/assistant/tts").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 2000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("text", text.take(450))
                put("gender", gender.id)
                put("presetId", presetId)
                put("locale", locale)
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }

            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return null
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()
            val json = JSONObject(body)
            val audioBase64 = json.optString("audioBase64").trim()
            if (audioBase64.isBlank()) return null
            val bytes = Base64.decode(audioBase64, Base64.DEFAULT)
            if (bytes.size < 200) return null

            cached.writeBytes(bytes)
            pruneOldCacheFiles()
            cached
        }.getOrNull()
    }

    private fun pruneOldCacheFiles() {
        val files = cacheDir.listFiles()?.sortedByDescending { it.lastModified() }.orEmpty()
        if (files.size > 30) {
            files.drop(30).forEach { runCatching { it.delete() } }
        }
    }

    private fun sha1Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-1").digest(input.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }
}

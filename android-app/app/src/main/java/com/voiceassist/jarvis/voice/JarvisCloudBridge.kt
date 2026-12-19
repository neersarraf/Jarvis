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

data class CloudFileAnalysisResponse(
    val documentType: String,
    val spokenSummary: String,
    val keyPoints: List<String>,
    val actionItems: List<String>
)

data class CloudAgentMissionResponse(
    val runId: String,
    val status: String,
    val summary: String,
    val pendingActionType: String = "",
    val pendingActionPreview: String = "",
    val safeAndroidCommands: List<String> = emptyList(),
    val safeReminders: List<Pair<String, Int>> = emptyList(),
    val safeMemories: List<Pair<String, String>> = emptyList()
)

data class CloudBriefingResponse(
    val spokenBriefing: String,
    val headline: String,
    val highlights: List<String>
)

data class CloudResearchStartResponse(
    val jobId: String,
    val status: String,
    val message: String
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

data class AiAutoMemoryItem(
    val key: String,
    val fact: String,
    val category: String = "personal"
)

data class AiBrainResponse(
    val mode: String,
    val spokenReply: String,
    val statusBadge: String,
    val needsLiveSearch: Boolean,
    val needsFollowUpMic: Boolean,
    val quickReplies: List<String>,
    val actions: List<AiPlannedAction>,
    val sources: List<Pair<String, String>>,
    val detectedEmotion: String = "calm",
    val voiceStyleHint: String = "",
    val autoMemories: List<AiAutoMemoryItem> = emptyList(),
    val heardTranscript: String = ""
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

    suspend fun checkServerHealth(baseUrl: String): String? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://")) return@withContext null
        runCatching {
            val conn = (URL("$cleanBase/api/health").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 3500
                readTimeout = 5000
            }
            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext null
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()
            val json = JSONObject(body)
            val ok = json.optBoolean("ok", false)
            val geminiReady = json.optBoolean("geminiConfigured", false)
            if (!ok) return@withContext null
            if (geminiReady) {
                "ONLINE · Gemini 4 AI Brain, Live Call, 70+ Interpreter, Search & PDF Reader READY!"
            } else {
                "Server reached, lekin Gemini API key configured nahi hai."
            }
        }.getOrNull()
    }

    suspend fun understandWithAi(
        baseUrl: String,
        utterance: String,
        assistantName: String,
        greetingPrefix: String,
        gender: VoiceGender,
        locale: String,
        recentTurns: List<Pair<String, String>>,
        deviceSnapshot: JSONObject,
        depthMode: String = "auto",
        persona: String = "companion"
    ): AiBrainResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || utterance.isBlank()) {
            return@withContext null
        }

        runCatching {
            val conn = (URL("$cleanBase/api/assistant/understand").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 3000
                readTimeout = 18000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }

            val turnsArray = JSONArray()
            for ((u, r) in recentTurns.takeLast(16)) {
                turnsArray.put(JSONObject().apply {
                    put("utterance", u.take(200))
                    put("reply", r.take(280))
                })
            }

            val payload = JSONObject().apply {
                put("utterance", utterance.take(800))
                put("assistantName", assistantName)
                put("greetingPrefix", greetingPrefix)
                put("greetingMode", if (greetingPrefix.isBlank()) "off" else "always")
                put("gender", gender.id)
                put("locale", locale)
                put("depthMode", depthMode)
                put("persona", persona)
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
            parseAiBrainResponseJson(body)
        }.getOrNull()
    }

    /**
     * Direct Multimodal Audio-to-Brain (/api/assistant/understand-audio):
     * Sends raw 16kHz WAV speech directly to Gemini so it hears whispers, background noise,
     * Indian Hinglish, AND vocal emotion with zero lossy ASR middleman!
     */
    suspend fun understandAudioWithAi(
        baseUrl: String,
        wavBase64: String,
        assistantName: String,
        greetingPrefix: String,
        gender: VoiceGender,
        locale: String,
        recentTurns: List<Pair<String, String>>,
        deviceSnapshot: JSONObject,
        depthMode: String = "auto",
        persona: String = "companion"
    ): AiBrainResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || wavBase64.length < 100) {
            return@withContext null
        }

        runCatching {
            val conn = (URL("$cleanBase/api/assistant/understand-audio").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 3500
                readTimeout = 20000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }

            val turnsArray = JSONArray()
            for ((u, r) in recentTurns.takeLast(16)) {
                turnsArray.put(JSONObject().apply {
                    put("utterance", u.take(200))
                    put("reply", r.take(280))
                })
            }

            val payload = JSONObject().apply {
                put("audioBase64", wavBase64)
                put("mimeType", "audio/wav")
                put("assistantName", assistantName)
                put("greetingPrefix", greetingPrefix)
                put("greetingMode", if (greetingPrefix.isBlank()) "off" else "always")
                put("gender", gender.id)
                put("locale", locale)
                put("depthMode", depthMode)
                put("persona", persona)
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
            parseAiBrainResponseJson(body)
        }.getOrNull()
    }

    private fun parseAiBrainResponseJson(body: String): AiBrainResponse? {
        val root = JSONObject(body)
        if (!root.optBoolean("ok", false)) return null
        val plan = root.optJSONObject("plan") ?: return null
        val spokenReply = plan.optString("spokenReply").trim()
        if (spokenReply.isBlank()) return null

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

        val autoMemories = mutableListOf<AiAutoMemoryItem>()
        val memArr = plan.optJSONArray("autoMemories")
        if (memArr != null) {
            for (i in 0 until memArr.length()) {
                val m = memArr.optJSONObject(i) ?: continue
                val key = m.optString("key").trim()
                val fact = m.optString("fact").trim()
                val category = m.optString("category", "personal").trim().ifBlank { "personal" }
                if (key.isNotBlank() && fact.isNotBlank()) {
                    autoMemories.add(AiAutoMemoryItem(key = key, fact = fact, category = category))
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

        return AiBrainResponse(
            mode = plan.optString("mode", "conversation").trim(),
            spokenReply = spokenReply,
            statusBadge = plan.optString("statusBadge", "AI · Assistant").trim(),
            needsLiveSearch = plan.optBoolean("needsLiveSearch", false),
            needsFollowUpMic = plan.optBoolean("needsFollowUpMic", false),
            quickReplies = quickReplies.take(3),
            actions = actions.take(5),
            sources = sources.take(4),
            detectedEmotion = plan.optString("detectedEmotion", "calm").trim(),
            voiceStyleHint = plan.optString("voiceStyleHint").trim(),
            autoMemories = autoMemories.take(2),
            heardTranscript = plan.optString("heardTranscript").trim()
        )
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

    suspend fun analyzeFileWithAi(
        baseUrl: String,
        fileBase64: String,
        mimeType: String,
        fileName: String,
        prompt: String,
        assistantName: String,
        locale: String
    ): CloudFileAnalysisResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || fileBase64.isBlank()) {
            return@withContext null
        }

        runCatching {
            val conn = (URL("$cleanBase/api/assistant/analyze-file").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 4000
                readTimeout = 28000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("fileBase64", fileBase64)
                put("mimeType", mimeType)
                put("fileName", fileName.take(120))
                put("prompt", prompt.take(360))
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
            val summary = json.optString("spokenSummary").trim()
            if (summary.isBlank()) return@withContext null

            val keyPoints = mutableListOf<String>()
            val kpArr = json.optJSONArray("keyPoints")
            if (kpArr != null) {
                for (i in 0 until kpArr.length()) {
                    val item = kpArr.optString(i).trim()
                    if (item.isNotBlank()) keyPoints.add(item)
                }
            }

            val actionItems = mutableListOf<String>()
            val actArr = json.optJSONArray("actionItems")
            if (actArr != null) {
                for (i in 0 until actArr.length()) {
                    val item = actArr.optString(i).trim()
                    if (item.isNotBlank()) actionItems.add(item)
                }
            }

            CloudFileAnalysisResponse(
                documentType = json.optString("documentType", "Document").trim(),
                spokenSummary = summary,
                keyPoints = keyPoints.take(6),
                actionItems = actionItems.take(5)
            )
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

    suspend fun runAutonomousMission(
        baseUrl: String,
        goal: String,
        assistantName: String,
        locale: String = "en-IN",
        memories: List<String> = emptyList()
    ): CloudAgentMissionResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || goal.isBlank()) {
            return@withContext null
        }
        runCatching {
            val conn = (URL("$cleanBase/api/agent/run").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 5000
                readTimeout = 35000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("goal", goal.take(900))
                put("assistantName", assistantName)
                put("locale", locale)
                if (memories.isNotEmpty()) {
                    put("memories", JSONArray(memories.take(15)))
                }
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext null
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()
            val json = JSONObject(body)
            val runObj = json.optJSONObject("run") ?: json
            val pendingObj = runObj.optJSONObject("pendingConfirmation")
            val sideEffects = runObj.optJSONArray("safeSideEffects")
            val androidCmds = mutableListOf<String>()
            val reminders = mutableListOf<Pair<String, Int>>()
            val savedMems = mutableListOf<Pair<String, String>>()
            if (sideEffects != null) {
                for (i in 0 until sideEffects.length()) {
                    val eff = sideEffects.optJSONObject(i) ?: continue
                    val kind = eff.optString("type").trim()
                    val data = eff.optJSONObject("payload") ?: JSONObject()
                    when (kind) {
                        "android_command" -> {
                            val cmd = data.optString("command").trim()
                            if (cmd.isNotBlank()) androidCmds.add(cmd)
                        }
                        "schedule_reminder" -> {
                            val title = data.optString("title").trim()
                            val mins = data.optInt("delayMinutes", 10).coerceIn(1, 1440)
                            if (title.isNotBlank()) reminders.add(title to mins)
                        }
                        "save_memory" -> {
                            val key = data.optString("key").trim()
                            val fact = data.optString("fact").trim()
                            if (fact.isNotBlank()) savedMems.add(key to fact)
                        }
                    }
                }
            }
            CloudAgentMissionResponse(
                runId = runObj.optString("id"),
                status = runObj.optString("status", "completed"),
                summary = runObj.optString("summary", runObj.optString("spokenSummary")).trim(),
                pendingActionType = pendingObj?.optString("actionType").orEmpty(),
                pendingActionPreview = pendingObj?.optString("preview").orEmpty(),
                safeAndroidCommands = androidCmds,
                safeReminders = reminders,
                safeMemories = savedMems
            )
        }.getOrNull()
    }

    suspend fun startDeepResearch(
        baseUrl: String,
        topic: String,
        locale: String = "en-IN"
    ): CloudResearchStartResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || topic.isBlank()) {
            return@withContext null
        }
        runCatching {
            val conn = (URL("$cleanBase/api/research/run").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 5000
                readTimeout = 20000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("topic", topic.take(600))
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
            CloudResearchStartResponse(
                jobId = json.optString("jobId"),
                status = json.optString("status", "running"),
                message = json.optString("message", "Deep research started in background.")
            )
        }.getOrNull()
    }

    suspend fun fetchDailyBriefing(
        baseUrl: String,
        assistantName: String,
        city: String = "",
        locale: String = "en-IN",
        reminders: List<String> = emptyList(),
        habits: List<String> = emptyList()
    ): CloudBriefingResponse? = withContext(Dispatchers.IO) {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://")) {
            return@withContext null
        }
        runCatching {
            val conn = (URL("$cleanBase/api/briefing/generate").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 5000
                readTimeout = 28000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("assistantName", assistantName)
                put("locale", locale)
                if (city.isNotBlank()) put("city", city)
                if (reminders.isNotEmpty()) put("reminders", JSONArray(reminders.take(10)))
                if (habits.isNotEmpty()) put("habits", JSONArray(habits.take(10)))
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return@withContext null
            }
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            conn.disconnect()
            val json = JSONObject(body)
            val highlightsArr = json.optJSONArray("highlights")
            val highlights = mutableListOf<String>()
            if (highlightsArr != null) {
                for (i in 0 until highlightsArr.length()) {
                    val h = highlightsArr.optString(i).trim()
                    if (h.isNotBlank()) highlights.add(h)
                }
            }
            CloudBriefingResponse(
                spokenBriefing = json.optString("spokenBriefing").trim(),
                headline = json.optString("headline", "Daily Briefing").trim(),
                highlights = highlights
            )
        }.getOrNull()
    }

    suspend fun speakWithHdVoice(
        baseUrl: String,
        text: String,
        gender: VoiceGender,
        locale: String,
        voiceStyleHint: String = "",
        expressiveMode: Boolean = true,
        onComplete: (() -> Unit)? = null
    ): Boolean {
        val cleanBase = baseUrl.trim().trimEnd('/')
        if (cleanBase.isBlank() || !cleanBase.startsWith("https://") || text.isBlank()) {
            return false
        }

        val wavFile = withContext(Dispatchers.IO) {
            fetchOrCacheWav(cleanBase, text, gender, locale, voiceStyleHint, expressiveMode)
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
        locale: String,
        voiceStyleHint: String,
        expressiveMode: Boolean
    ): File? {
        val key = sha1Hex("${gender.id}|$locale|$expressiveMode|${voiceStyleHint.take(40)}|${text.trim()}")
        val cached = File(cacheDir, "$key.wav")
        if (cached.exists() && cached.length() > 200) {
            return cached
        }

        return runCatching {
            val presetId = if (gender == VoiceGender.FEMALE) "friday_kore_natural" else "jarvis_charon_natural"
            val conn = (URL("$cleanBase/api/assistant/tts").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 2500
                readTimeout = 14000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            val payload = JSONObject().apply {
                put("text", text.take(650))
                put("gender", gender.id)
                put("presetId", presetId)
                put("locale", locale)
                if (voiceStyleHint.isNotBlank()) put("voiceStyleHint", voiceStyleHint.take(160))
                put("expressiveMode", expressiveMode)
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

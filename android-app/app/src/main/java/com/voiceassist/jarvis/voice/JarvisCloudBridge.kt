package com.voiceassist.jarvis.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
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

/**
 * Hybrid online bridge connecting the Android APK to the Jarvis server for:
 *  1) Live Weather / Real-Time Google Search Grounding (/api/assistant/search)
 *  2) Realistic Male / Female Human HD Neural Voice (/api/assistant/tts) with local WAV cache
 * Automatically returns null/false when offline so the APK falls back seamlessly to local offline execution & TTS.
 */
class JarvisCloudBridge(private val context: Context) {

    private var activePlayer: MediaPlayer? = null
    private val cacheDir = File(context.cacheDir, "jarvis_hd_tts").apply { mkdirs() }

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

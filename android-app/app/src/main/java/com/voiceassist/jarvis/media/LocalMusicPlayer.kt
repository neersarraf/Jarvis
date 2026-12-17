package com.voiceassist.jarvis.media

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import java.util.Locale

data class LocalAudioTrack(
    val id: Long,
    val title: String,
    val artist: String,
    val uri: Uri,
    val durationMs: Long
)

/**
 * Built-in Offline Phone MP3/M4A Library Scanner & Background Audio Player.
 * Scans real audio tracks stored on the phone via MediaStore.Audio, matches by song name
 * or Hindi mood keywords, and plays directly with voice Next/Previous/Pause/Resume controls.
 */
object LocalMusicPlayer {

    private var player: MediaPlayer? = null
    private var playlist: List<LocalAudioTrack> = emptyList()
    private var currentIndex: Int = -1
    private var appContext: Context? = null
    private var audioFocusRequest: AudioFocusRequest? = null

    fun hasAudioPermission(context: Context): Boolean {
        val perm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Manifest.permission.READ_MEDIA_AUDIO
        } else {
            Manifest.permission.READ_EXTERNAL_STORAGE
        }
        return ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
    }

    fun scanDeviceSongs(context: Context): List<LocalAudioTrack> {
        if (!hasAudioPermission(context)) return emptyList()
        val tracks = mutableListOf<LocalAudioTrack>()
        val projection = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.DURATION
        )
        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0 AND ${MediaStore.Audio.Media.DURATION} >= 25000"
        val sortOrder = "${MediaStore.Audio.Media.DATE_ADDED} DESC"

        runCatching {
            context.contentResolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection,
                selection,
                null,
                sortOrder
            )?.use { cursor ->
                val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                val titleCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
                val artistCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
                val durCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
                while (cursor.moveToNext()) {
                    val id = cursor.getLong(idCol)
                    val title = cursor.getString(titleCol)?.trim().orEmpty()
                    val artist = cursor.getString(artistCol)?.trim().orEmpty().ifBlank { "Offline Library" }
                    val dur = cursor.getLong(durCol)
                    if (title.isNotBlank()) {
                        val contentUri = ContentUris.withAppendedId(
                            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                            id
                        )
                        tracks.add(LocalAudioTrack(id, title, artist, contentUri, dur))
                    }
                }
            }
        }
        return tracks
    }

    fun playMatching(context: Context, query: String? = null, moodHint: String? = null): LocalAudioTrack? {
        appContext = context.applicationContext
        val allTracks = scanDeviceSongs(context)
        if (allTracks.isEmpty()) return null

        val cleanQuery = query?.trim()?.lowercase(Locale.ROOT).orEmpty()
        val cleanMood = moodHint?.trim()?.lowercase(Locale.ROOT).orEmpty()

        val selectedIdx = when {
            cleanQuery.isNotBlank() -> {
                val exactIdx = allTracks.indexOfFirst {
                    it.title.lowercase(Locale.ROOT).contains(cleanQuery) ||
                        it.artist.lowercase(Locale.ROOT).contains(cleanQuery)
                }
                if (exactIdx >= 0) exactIdx else {
                    val tokens = cleanQuery.split(Regex("\\s+")).filter { it.length >= 3 }
                    allTracks.indexOfFirst { t ->
                        val hay = "${t.title} ${t.artist}".lowercase(Locale.ROOT)
                        tokens.any { hay.contains(it) }
                    }.takeIf { it >= 0 } ?: 0
                }
            }
            cleanMood.isNotBlank() -> {
                val moodKeywords = when {
                    cleanMood.contains("romantic") -> listOf("love", "pyar", "dil", "ishq", "arijit", "tum", "kesariya")
                    cleanMood.contains("party") -> listOf("party", "dance", "dj", "remix", "club", "badshah", "kala")
                    cleanMood.contains("lofi") -> listOf("lofi", "slowed", "reverb", "chill", "soft", "unplugged")
                    cleanMood.contains("sad") -> listOf("sad", "dard", "channa", "alone", "bekhayali", "judai")
                    cleanMood.contains("workout") -> listOf("gym", "workout", "zinda", "energy", "rap", "rock")
                    cleanMood.contains("devotional") -> listOf("bhajan", "aarti", "hanuman", "krishna", "shiv", "ram")
                    else -> emptyList()
                }
                allTracks.indexOfFirst { t ->
                    val hay = "${t.title} ${t.artist}".lowercase(Locale.ROOT)
                    moodKeywords.any { hay.contains(it) }
                }.takeIf { it >= 0 } ?: 0
            }
            else -> 0
        }

        playlist = allTracks
        return startTrackAt(selectedIdx)
    }

    fun playNext(): LocalAudioTrack? {
        if (playlist.isEmpty()) return null
        val nextIdx = (currentIndex + 1) % playlist.size
        return startTrackAt(nextIdx)
    }

    fun playPrevious(): LocalAudioTrack? {
        if (playlist.isEmpty()) return null
        val prevIdx = if (currentIndex <= 0) playlist.size - 1 else currentIndex - 1
        return startTrackAt(prevIdx)
    }

    fun pause(): Boolean {
        val p = player ?: return false
        return if (p.isPlaying) {
            runCatching { p.pause() }
            true
        } else {
            false
        }
    }

    fun resume(): Boolean {
        val p = player ?: return false
        return if (!p.isPlaying) {
            runCatching { p.start() }
            true
        } else {
            false
        }
    }

    fun isPlaying(): Boolean = runCatching { player?.isPlaying == true }.getOrDefault(false)

    fun currentTrack(): LocalAudioTrack? = playlist.getOrNull(currentIndex)

    fun stop() {
        runCatching {
            player?.stop()
            player?.release()
        }
        player = null
        abandonAudioFocus()
    }

    private fun requestAudioFocus(ctx: Context) {
        runCatching {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    .setAcceptsDelayedFocusGain(false)
                    .setOnAudioFocusChangeListener { change ->
                        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                            pause()
                        }
                    }
                    .build()
                audioFocusRequest = req
                am.requestAudioFocus(req)
            } else {
                @Suppress("DEPRECATION")
                am.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
            }
        }
    }

    private fun abandonAudioFocus() {
        val ctx = appContext ?: return
        runCatching {
            val am = ctx.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest?.let { am.abandonAudioFocusRequest(it) }
                audioFocusRequest = null
            } else {
                @Suppress("DEPRECATION")
                am.abandonAudioFocus(null)
            }
        }
    }

    private fun startTrackAt(index: Int, attempt: Int = 0): LocalAudioTrack? {
        val ctx = appContext ?: return null
        val track = playlist.getOrNull(index) ?: return null
        stop()
        requestAudioFocus(ctx)
        var created: MediaPlayer? = null
        return runCatching {
            val mp = MediaPlayer().apply {
                created = this
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                setDataSource(ctx, track.uri)
                setOnCompletionListener { playNext() }
                setOnErrorListener { _, _, _ ->
                    stop()
                    if (attempt < 2 && playlist.size > 1) {
                        val nextIdx = (index + 1) % playlist.size
                        startTrackAt(nextIdx, attempt + 1)
                    }
                    true
                }
                prepare()
                start()
            }
            player = mp
            currentIndex = index
            track
        }.getOrElse {
            runCatching { created?.release() }
            player = null
            if (attempt < 2 && playlist.size > 1) {
                val nextIdx = (index + 1) % playlist.size
                startTrackAt(nextIdx, attempt + 1)
            } else {
                abandonAudioFocus()
                null
            }
        }
    }
}

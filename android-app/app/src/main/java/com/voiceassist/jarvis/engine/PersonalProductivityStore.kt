package com.voiceassist.jarvis.engine

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.CalendarContract
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

data class SavedNoteItem(
    val id: String,
    val content: String,
    val category: String, // "shopping", "note", "todo"
    val createdAt: String
)

class PersonalProductivityStore(private val context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun loadNotes(category: String? = null): List<SavedNoteItem> {
        val raw = prefs.getString(KEY_NOTES, "[]").orEmpty()
        val list = mutableListOf<SavedNoteItem>()
        runCatching {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val obj = arr.getJSONObject(i)
                val item = SavedNoteItem(
                    id = obj.optString("id"),
                    content = obj.optString("content"),
                    category = obj.optString("category", "note"),
                    createdAt = obj.optString("createdAt")
                )
                if (item.content.isNotBlank() && (category == null || item.category == category)) {
                    list.add(item)
                }
            }
        }
        return list
    }

    fun addNote(content: String, category: String): SavedNoteItem {
        val now = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date())
        val item = SavedNoteItem(
            id = "n-${System.currentTimeMillis()}",
            content = content.trim(),
            category = category,
            createdAt = now
        )
        val current = loadNotes().toMutableList()
        current.add(0, item)
        saveNotes(current.take(60))
        return item
    }

    fun clearNotes(category: String? = null): Int {
        val current = loadNotes()
        val remaining = if (category == null) emptyList() else current.filter { it.category != category }
        val removed = current.size - remaining.size
        saveNotes(remaining)
        return removed
    }

    fun deleteLatestNote(category: String? = null): SavedNoteItem? {
        val current = loadNotes().toMutableList()
        val idx = if (category == null) 0 else current.indexOfFirst { it.category == category }
        if (idx !in current.indices) return null
        val removed = current.removeAt(idx)
        saveNotes(current)
        return removed
    }

    fun deleteNoteById(id: String): Boolean {
        val current = loadNotes()
        val remaining = current.filterNot { it.id == id }
        if (remaining.size == current.size) return false
        saveNotes(remaining)
        return true
    }

    fun searchNotes(query: String): List<SavedNoteItem> {
        val q = query.trim().lowercase(Locale.ROOT)
        if (q.isBlank()) return emptyList()
        return loadNotes().filter { it.content.lowercase(Locale.ROOT).contains(q) }
    }

    private fun saveNotes(items: List<SavedNoteItem>) {
        val arr = JSONArray()
        for (item in items) {
            arr.put(
                JSONObject().apply {
                    put("id", item.id)
                    put("content", item.content)
                    put("category", item.category)
                    put("createdAt", item.createdAt)
                }
            )
        }
        prefs.edit().putString(KEY_NOTES, arr.toString()).apply()
    }

    fun openCalendarInsert(title: String, tomorrow: Boolean, hour24: Int = 15): Boolean {
        val cal = Calendar.getInstance().apply {
            if (tomorrow) add(Calendar.DAY_OF_YEAR, 1)
            set(Calendar.HOUR_OF_DAY, hour24.coerceIn(0, 23))
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
        }
        val intent = Intent(Intent.ACTION_INSERT).apply {
            data = CalendarContract.Events.CONTENT_URI
            putExtra(CalendarContract.Events.TITLE, title)
            putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, cal.timeInMillis)
            putExtra(CalendarContract.EXTRA_EVENT_END_TIME, cal.timeInMillis + 60L * 60L * 1000L)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            true
        }.getOrDefault(false)
    }

    fun launchGoogleMapsNavigation(destination: String): Boolean {
        val navUri = Uri.parse("google.navigation:q=${Uri.encode(destination.trim())}")
        val mapsIntent = Intent(Intent.ACTION_VIEW, navUri).apply {
            setPackage("com.google.android.apps.maps")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(mapsIntent)
            true
        }.getOrElse {
            runCatching {
                val webUri = Uri.parse(
                    "https://www.google.com/maps/dir/?api=1&destination=${Uri.encode(destination.trim())}"
                )
                context.startActivity(Intent(Intent.ACTION_VIEW, webUri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            }.getOrDefault(false)
        }
    }

    fun launchNearbyPlacesSearch(placeQuery: String): Boolean {
        val encoded = Uri.encode("${placeQuery.trim()} near me")
        val geoUri = Uri.parse("geo:0,0?q=$encoded")
        val mapsIntent = Intent(Intent.ACTION_VIEW, geoUri).apply {
            setPackage("com.google.android.apps.maps")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(mapsIntent)
            true
        }.getOrElse {
            runCatching {
                val webUri = Uri.parse("https://www.google.com/maps/search/?api=1&query=$encoded")
                context.startActivity(Intent(Intent.ACTION_VIEW, webUri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            }.getOrDefault(false)
        }
    }

    companion object {
        private const val PREFS_NAME = "jarvis_productivity_store"
        private const val KEY_NOTES = "notes_json"
    }
}

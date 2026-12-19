package com.voiceassist.jarvis.engine

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.voiceassist.jarvis.voice.JarvisReminderReceiver
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID

data class VaultMemoryFact(
    val id: String,
    val key: String,
    val fact: String,
    val category: String,
    val updatedAtMs: Long
)

data class VaultExpense(
    val id: String,
    val amount: Double,
    val category: String,
    val note: String,
    val dateIso: String,
    val createdAtMs: Long
)

data class VaultHabit(
    val id: String,
    val name: String,
    val streak: Int,
    val lastCheckedDate: String
)

data class VaultScheduledReminder(
    val id: String,
    val title: String,
    val dueAtMs: Long,
    val triggered: Boolean
)

/**
 * Persistent on-device vault for Jarvis Long-Term Personal Memory, Voice Expense Tracker,
 * Daily Habit Tracker, Exact-Time Speaking Reminders (backed by Android AlarmManager),
 * and JSON backup/restore sync.
 */
class PersonalAssistantVault(private val context: Context) {

    private val prefs = context.getSharedPreferences("jarvis_personal_vault_v1", Context.MODE_PRIVATE)

    // ==================== 1. LONG-TERM PERSONAL MEMORY ====================
    fun listMemories(): List<VaultMemoryFact> {
        val raw = prefs.getString(KEY_MEMORIES, "[]").orEmpty()
        return runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { idx ->
                val obj = arr.optJSONObject(idx) ?: return@mapNotNull null
                val fact = obj.optString("fact").trim()
                if (fact.isBlank()) return@mapNotNull null
                VaultMemoryFact(
                    id = obj.optString("id").ifBlank { UUID.randomUUID().toString() },
                    key = obj.optString("key").ifBlank { fact.take(32) },
                    fact = fact,
                    category = obj.optString("category", "other").ifBlank { "other" },
                    updatedAtMs = obj.optLong("updatedAtMs", System.currentTimeMillis())
                )
            }
        }.getOrDefault(emptyList())
    }

    fun rememberFact(key: String, fact: String, category: String = "other"): VaultMemoryFact {
        val cleanFact = fact.trim().take(400)
        val cleanKey = key.trim().ifBlank { cleanFact.split(Regex("\\s+")).take(4).joinToString(" ") }.take(80)
        val current = listMemories().toMutableList()
        val existingIdx = current.indexOfFirst { it.key.equals(cleanKey, ignoreCase = true) }
        val entry = VaultMemoryFact(
            id = if (existingIdx >= 0) current[existingIdx].id else UUID.randomUUID().toString(),
            key = cleanKey,
            fact = cleanFact,
            category = category.ifBlank { inferMemoryCategory(cleanFact) },
            updatedAtMs = System.currentTimeMillis()
        )
        if (existingIdx >= 0) current[existingIdx] = entry else current.add(0, entry)
        saveMemories(current.take(60))
        return entry
    }

    fun recallMemories(query: String): List<VaultMemoryFact> {
        val q = query.trim().lowercase(Locale.ROOT)
        val all = listMemories()
        if (q.isBlank()) return all.take(8)
        val tokens = q.split(Regex("\\s+")).filter { it.length >= 2 }
        return all.filter { m ->
            val hay = "${m.key} ${m.fact} ${m.category}".lowercase(Locale.ROOT)
            hay.contains(q) || (tokens.isNotEmpty() && tokens.any { hay.contains(it) })
        }
    }

    fun forgetMemory(query: String): VaultMemoryFact? {
        val q = query.trim().lowercase(Locale.ROOT)
        if (q.isBlank()) return null
        val current = listMemories().toMutableList()
        val idx = current.indexOfFirst {
            it.key.lowercase(Locale.ROOT).contains(q) || it.fact.lowercase(Locale.ROOT).contains(q)
        }
        if (idx < 0) return null
        val removed = current.removeAt(idx)
        saveMemories(current)
        return removed
    }

    fun deleteMemoryById(id: String): Boolean {
        val current = listMemories()
        val remaining = current.filterNot { it.id == id }
        if (remaining.size == current.size) return false
        saveMemories(remaining)
        return true
    }

    fun memoriesSnapshotArray(): JSONArray {
        val arr = JSONArray()
        for (m in listMemories().take(25)) {
            arr.put("${m.key}: ${m.fact}")
        }
        return arr
    }

    private fun saveMemories(items: List<VaultMemoryFact>) {
        val arr = JSONArray()
        for (m in items) {
            arr.put(JSONObject().apply {
                put("id", m.id)
                put("key", m.key)
                put("fact", m.fact)
                put("category", m.category)
                put("updatedAtMs", m.updatedAtMs)
            })
        }
        prefs.edit().putString(KEY_MEMORIES, arr.toString()).apply()
    }

    // ==================== 2. VOICE EXPENSE TRACKER ====================
    fun listExpenses(): List<VaultExpense> {
        val raw = prefs.getString(KEY_EXPENSES, "[]").orEmpty()
        return runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { idx ->
                val obj = arr.optJSONObject(idx) ?: return@mapNotNull null
                val amt = obj.optDouble("amount", 0.0)
                if (amt <= 0.0) return@mapNotNull null
                VaultExpense(
                    id = obj.optString("id").ifBlank { UUID.randomUUID().toString() },
                    amount = amt,
                    category = obj.optString("category", "other").ifBlank { "other" },
                    note = obj.optString("note", "Expense").ifBlank { "Expense" },
                    dateIso = obj.optString("dateIso").ifBlank { todayIso() },
                    createdAtMs = obj.optLong("createdAtMs", System.currentTimeMillis())
                )
            }
        }.getOrDefault(emptyList())
    }

    fun logExpense(amount: Double, category: String, note: String): VaultExpense {
        val cleanNote = note.trim().ifBlank { "General Expense" }.take(140)
        val cat = category.lowercase(Locale.ROOT).takeIf {
            it in setOf("food", "transport", "bills", "shopping", "health", "other")
        } ?: inferExpenseCategory(cleanNote)
        val entry = VaultExpense(
            id = UUID.randomUUID().toString(),
            amount = amount,
            category = cat,
            note = cleanNote,
            dateIso = todayIso(),
            createdAtMs = System.currentTimeMillis()
        )
        val current = listExpenses().toMutableList()
        current.add(0, entry)
        saveExpenses(current.take(200))
        return entry
    }

    fun deleteExpenseById(id: String): Boolean {
        val current = listExpenses()
        val remaining = current.filterNot { it.id == id }
        if (remaining.size == current.size) return false
        saveExpenses(remaining)
        return true
    }

    fun summarizeExpenses(mode: String = "month"): String {
        val today = todayIso()
        val monthPrefix = today.take(7)
        val filtered = listExpenses().filter {
            when (mode.lowercase(Locale.ROOT)) {
                "today" -> it.dateIso == today
                "all" -> true
                else -> it.dateIso.startsWith(monthPrefix)
            }
        }
        val label = when (mode.lowercase(Locale.ROOT)) {
            "today" -> "Aaj"
            "all" -> "Ab tak"
            else -> "Is mahine"
        }
        if (filtered.isEmpty()) return "$label koi kharcha record nahi hua hai."
        val total = filtered.sumOf { it.amount }
        val totalFormatted = if (total % 1.0 == 0.0) total.toInt().toString() else String.format(Locale.US, "%.2f", total)
        val topCat = filtered.groupBy { it.category }.maxByOrNull { (_, list) -> list.sumOf { it.amount } }
        val topPart = if (topCat != null) {
            val catSum = topCat.value.sumOf { it.amount }.toInt()
            " Sabse zyada ${topCat.key} par $catSum rupaye kharch hue."
        } else ""
        return "$label aapne kul $totalFormatted rupaye (${filtered.size} entries) kharch kiye hain.$topPart"
    }

    private fun saveExpenses(items: List<VaultExpense>) {
        val arr = JSONArray()
        for (e in items) {
            arr.put(JSONObject().apply {
                put("id", e.id)
                put("amount", e.amount)
                put("category", e.category)
                put("note", e.note)
                put("dateIso", e.dateIso)
                put("createdAtMs", e.createdAtMs)
            })
        }
        prefs.edit().putString(KEY_EXPENSES, arr.toString()).apply()
    }

    // ==================== 3. DAILY HABIT TRACKER ====================
    fun listHabits(): List<VaultHabit> {
        val raw = prefs.getString(KEY_HABITS, "[]").orEmpty()
        return runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { idx ->
                val obj = arr.optJSONObject(idx) ?: return@mapNotNull null
                val name = obj.optString("name").trim()
                if (name.isBlank()) return@mapNotNull null
                VaultHabit(
                    id = obj.optString("id").ifBlank { UUID.randomUUID().toString() },
                    name = name,
                    streak = obj.optInt("streak", 0),
                    lastCheckedDate = obj.optString("lastCheckedDate")
                )
            }
        }.getOrDefault(emptyList())
    }

    fun addHabit(name: String): VaultHabit {
        val clean = name.trim().take(80)
        val current = listHabits().toMutableList()
        val existing = current.firstOrNull { it.name.equals(clean, ignoreCase = true) }
        if (existing != null) return existing
        val created = VaultHabit(UUID.randomUUID().toString(), clean, 0, "")
        current.add(0, created)
        saveHabits(current.take(30))
        return created
    }

    fun markHabitDone(name: String): VaultHabit {
        val today = todayIso()
        val clean = name.trim().take(80)
        val current = listHabits().toMutableList()
        val idx = current.indexOfFirst {
            it.name.equals(clean, ignoreCase = true) || it.name.lowercase(Locale.ROOT).contains(clean.lowercase(Locale.ROOT))
        }
        val updated = if (idx >= 0) {
            val old = current[idx]
            val newStreak = if (old.lastCheckedDate == today) old.streak else old.streak + 1
            old.copy(streak = newStreak, lastCheckedDate = today).also { current[idx] = it }
        } else {
            VaultHabit(UUID.randomUUID().toString(), clean, 1, today).also { current.add(0, it) }
        }
        saveHabits(current.take(30))
        return updated
    }

    fun deleteHabitById(id: String): Boolean {
        val current = listHabits()
        val remaining = current.filterNot { it.id == id }
        if (remaining.size == current.size) return false
        saveHabits(remaining)
        return true
    }

    fun habitStatusSummary(): String {
        val all = listHabits()
        if (all.isEmpty()) return "Abhi koi daily habit add nahi hai. Boliye: 'Gym habit add karo'."
        val today = todayIso()
        val doneCount = all.count { it.lastCheckedDate == today }
        val details = all.take(4).joinToString(", ") { h ->
            val flag = if (h.lastCheckedDate == today) "done" else "pending"
            "${h.name} ($flag, ${h.streak} din streak)"
        }
        return "Aaj ${all.size} habits me se $doneCount complete hain: $details."
    }

    private fun saveHabits(items: List<VaultHabit>) {
        val arr = JSONArray()
        for (h in items) {
            arr.put(JSONObject().apply {
                put("id", h.id)
                put("name", h.name)
                put("streak", h.streak)
                put("lastCheckedDate", h.lastCheckedDate)
            })
        }
        prefs.edit().putString(KEY_HABITS, arr.toString()).apply()
    }

    // ==================== 4. EXACT-TIME SPEAKING REMINDERS ====================
    fun listScheduledReminders(): List<VaultScheduledReminder> {
        val raw = prefs.getString(KEY_SCHEDULED_REMINDERS, "[]").orEmpty()
        return runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { idx ->
                val obj = arr.optJSONObject(idx) ?: return@mapNotNull null
                val title = obj.optString("title").trim()
                if (title.isBlank()) return@mapNotNull null
                VaultScheduledReminder(
                    id = obj.optString("id").ifBlank { UUID.randomUUID().toString() },
                    title = title,
                    dueAtMs = obj.optLong("dueAtMs", 0L),
                    triggered = obj.optBoolean("triggered", false)
                )
            }
        }.getOrDefault(emptyList())
    }

    fun scheduleSpeakingReminder(title: String, dueAtMs: Long): VaultScheduledReminder {
        val cleanTitle = title.trim().take(200)
        val id = UUID.randomUUID().toString()
        val item = VaultScheduledReminder(id, cleanTitle, dueAtMs, false)
        val current = listScheduledReminders().toMutableList()
        current.add(0, item)
        saveScheduledReminders(current.take(40))
        registerSystemAlarm(item)
        return item
    }

    fun markReminderTriggered(id: String) {
        val updated = listScheduledReminders().map {
            if (it.id == id) it.copy(triggered = true) else it
        }
        saveScheduledReminders(updated)
    }

    fun deleteReminderById(id: String): Boolean {
        val current = listScheduledReminders()
        val remaining = current.filterNot { it.id == id }
        if (remaining.size == current.size) return false
        saveScheduledReminders(remaining)
        return true
    }

    private fun registerSystemAlarm(item: VaultScheduledReminder) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val intent = Intent(context, JarvisReminderReceiver::class.java).apply {
            action = JarvisReminderReceiver.ACTION_SPEAKING_REMINDER
            putExtra(JarvisReminderReceiver.EXTRA_REMINDER_ID, item.id)
            putExtra(JarvisReminderReceiver.EXTRA_REMINDER_TITLE, item.title)
        }
        val pi = PendingIntent.getBroadcast(
            context,
            item.id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        runCatching {
            val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms()
            if (canExact) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.dueAtMs, pi)
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.dueAtMs, pi)
            }
        }
    }

    private fun saveScheduledReminders(items: List<VaultScheduledReminder>) {
        val arr = JSONArray()
        for (r in items) {
            arr.put(JSONObject().apply {
                put("id", r.id)
                put("title", r.title)
                put("dueAtMs", r.dueAtMs)
                put("triggered", r.triggered)
            })
        }
        prefs.edit().putString(KEY_SCHEDULED_REMINDERS, arr.toString()).apply()
    }

    // ==================== 5. BACKUP & RESTORE JSON ====================
    fun exportVaultJson(): String {
        return JSONObject().apply {
            put("version", 1)
            put("exportedAt", System.currentTimeMillis())
            put("memories", JSONArray(prefs.getString(KEY_MEMORIES, "[]")))
            put("expenses", JSONArray(prefs.getString(KEY_EXPENSES, "[]")))
            put("habits", JSONArray(prefs.getString(KEY_HABITS, "[]")))
            put("scheduledReminders", JSONArray(prefs.getString(KEY_SCHEDULED_REMINDERS, "[]")))
        }.toString()
    }

    fun importVaultJson(jsonText: String): Boolean {
        return runCatching {
            val obj = JSONObject(jsonText.trim())
            val ed = prefs.edit()
            obj.optJSONArray("memories")?.let { ed.putString(KEY_MEMORIES, it.toString()) }
            obj.optJSONArray("expenses")?.let { ed.putString(KEY_EXPENSES, it.toString()) }
            obj.optJSONArray("habits")?.let { ed.putString(KEY_HABITS, it.toString()) }
            obj.optJSONArray("scheduledReminders")?.let { ed.putString(KEY_SCHEDULED_REMINDERS, it.toString()) }
            ed.apply()
            // Re-arm upcoming scheduled reminders after restore
            val now = System.currentTimeMillis()
            listScheduledReminders().filter { !it.triggered && it.dueAtMs > now }.forEach { registerSystemAlarm(it) }
            true
        }.getOrDefault(false)
    }

    fun computeDueTimeMs(delayMinutes: Int?, hour24: Int?, minute: Int?): Long {
        val now = System.currentTimeMillis()
        if (delayMinutes != null && delayMinutes > 0) {
            return now + delayMinutes.toLong() * 60_000L
        }
        if (hour24 != null) {
            val cal = Calendar.getInstance().apply {
                set(Calendar.HOUR_OF_DAY, hour24.coerceIn(0, 23))
                set(Calendar.MINUTE, (minute ?: 0).coerceIn(0, 59))
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }
            if (cal.timeInMillis <= now) cal.add(Calendar.DAY_OF_YEAR, 1)
            return cal.timeInMillis
        }
        return now + 10 * 60_000L
    }

    private fun todayIso(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun inferMemoryCategory(text: String): String {
        val l = text.lowercase(Locale.ROOT)
        return when {
            Regex("\\b(bike|car|gaadi|gadi|scooter|vehicle|rc|license)\\b").containsMatchIn(l) -> "vehicle"
            Regex("\\b(mom|mummy|papa|dad|wife|bhai|sister|family|birthday|anniversary)\\b").containsMatchIn(l) -> "family"
            Regex("\\b(office|boss|company|work|client|project)\\b").containsMatchIn(l) -> "work"
            Regex("\\b(pasand|like|love|favorite|prefer|allergy)\\b").containsMatchIn(l) -> "preference"
            Regex("\\b(address|ghar|home|blood|pan|aadhaar|pin)\\b").containsMatchIn(l) -> "personal"
            else -> "other"
        }
    }

    private fun inferExpenseCategory(text: String): String {
        val l = text.lowercase(Locale.ROOT)
        return when {
            Regex("\\b(petrol|diesel|auto|cab|uber|ola|metro|bus|train|fuel|ticket)\\b").containsMatchIn(l) -> "transport"
            Regex("\\b(food|khana|chai|coffee|lunch|dinner|breakfast|zomato|swiggy|sabzi|milk)\\b").containsMatchIn(l) -> "food"
            Regex("\\b(bill|electricity|bijli|recharge|wifi|rent|kiraya|gas|emi)\\b").containsMatchIn(l) -> "bills"
            Regex("\\b(medicine|dawai|doctor|hospital|pharmacy|gym)\\b").containsMatchIn(l) -> "health"
            Regex("\\b(shopping|amazon|flipkart|clothes|shoes|mobile|gift)\\b").containsMatchIn(l) -> "shopping"
            else -> "other"
        }
    }

    companion object {
        private const val KEY_MEMORIES = "memories_json"
        private const val KEY_EXPENSES = "expenses_json"
        private const val KEY_HABITS = "habits_json"
        private const val KEY_SCHEDULED_REMINDERS = "scheduled_reminders_json"
    }
}

package com.voiceassist.jarvis.engine

import android.Manifest
import android.app.SearchManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.SystemClock
import android.provider.AlarmClock
import android.provider.CallLog
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.Settings
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.view.KeyEvent
import androidx.core.content.ContextCompat
import com.voiceassist.jarvis.accessibility.WhatsAppAccessibilityService
import com.voiceassist.jarvis.hardware.DeviceHardwareController
import com.voiceassist.jarvis.media.LocalMusicPlayer
import com.voiceassist.jarvis.notifications.AssistantNotificationListenerService
import com.voiceassist.jarvis.ui.JarvisVideoRecorderActivity
import com.voiceassist.jarvis.voice.AiBrainResponse
import com.voiceassist.jarvis.voice.AiPlannedAction
import com.voiceassist.jarvis.voice.VoiceProfileManager
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class JarvisActionOutput(
    val spokenText: String,
    val statusBadge: String,
    val success: Boolean = true,
    val autoListenFollowUp: Boolean = false,
    val quickReplies: List<String> = emptyList(),
    val requestsCameraVision: Boolean = false,
    val visionPrompt: String = "",
    val requestsTranslationText: String = "",
    val requestsTranslationTargetLang: String = ""
)

private sealed class PendingPrompt {
    data class AwaitingSim(
        val displayName: String,
        val phoneNumber: String,
        val useSpeakerphone: Boolean = false
    ) : PendingPrompt()
    data class AwaitingMusicMood(val preferredSource: String) : PendingPrompt()
    data class AwaitingDraftConfirm(
        val channel: String,
        val target: String,
        val subject: String,
        val message: String
    ) : PendingPrompt()
}

class JarvisCommandEngine(
    private val context: Context,
    private val profileManager: VoiceProfileManager,
    private val customTriggerStore: CustomTriggerStore = CustomTriggerStore(context),
    private val hardwareController: DeviceHardwareController = DeviceHardwareController(context),
    val productivityStore: PersonalProductivityStore = PersonalProductivityStore(context),
    val vault: PersonalAssistantVault = PersonalAssistantVault(context)
) {

    private val remindersPrefs = context.getSharedPreferences("jarvis_reminders", Context.MODE_PRIVATE)
    private var pendingPrompt: PendingPrompt? = null
    private var lastSpokenResponse: String = ""

    fun isLiveWebOrWeatherQuery(utterance: String): Boolean {
        val lower = HinglishNaturalUnderstanding.normalize(utterance).lowercase(Locale.ROOT)
        return Regex("\\b(weather|mausam|baarish|rain|temperature|forecast|news|khabar|headlines|cricket|match|score|ipl|gold\\s*rate|dollar\\s*rate|who\\s+is|who\\s+won)\\b")
            .containsMatchIn(lower)
    }

    fun clearPendingPrompt() {
        pendingPrompt = null
    }

    fun hasActivePendingPrompt(): Boolean = pendingPrompt != null

    /**
     * Returns true ONLY for ultra-fast local commands that should never wait for a network round-trip
     * (wake-word-only ack, active SIM/mood prompt reply, repeat last reply, video stop, or user-defined custom trigger).
     */
    fun isInstantLocalOnlyCommand(rawUtterance: String): Boolean {
        val cleaned = HinglishNaturalUnderstanding.normalize(rawUtterance)
        if (cleaned.isEmpty()) return true
        val lower = cleaned.lowercase(Locale.ROOT)
        if (pendingPrompt != null) {
            val looksLikeNewCommand = Regex(
                "\\b(hey\\s+jarvis|jarvis|torch|flashlight|video|selfie|photo|camera|whatsapp|sms|alarm|timer|battery|health|brightness|volume|wifi|wi-fi|bluetooth|dnd|silent|open\\s+|kholo|play\\s+store|amazon|flipkart|google|youtube\\s+par|paas\\s+me|navigate|rasta|emergency|sos|joke|call\\s+)\\b"
            ).containsMatchIn(lower)
            if (!looksLikeNewCommand) return true
        }
        val wakeMatch = Regex("^(hey\\s+|ok\\s+|okay\\s+|hello\\s+|hi\\s+|suno\\s+)?(jarvis|jarvish|jarves|jarviz|jarvs|charvis|garvis|javis|friday)[,!?.\\s]*")
            .find(lower)
        if (wakeMatch != null && lower.removeRange(wakeMatch.range).trim().isEmpty()) return true
        if (Regex("^(repeat|dobara\\s+bolo|phir\\s+se\\s+bolo|kya\\s+bola|repeat\\s+that|say\\s+again)$").matches(lower)) return true
        if (isVideoStopIntent(lower)) return true
        if (customTriggerStore.match(cleaned) != null) return true
        return false
    }

    /**
     * Builds a compact, privacy-safe snapshot of current phone state so the Online AI Brain
     * can resolve real contact names, summarize unread alerts, and reason with real time & battery.
     */
    fun buildDeviceSnapshot(): JSONObject {
        val snapshot = JSONObject()
        val now = Date()
        snapshot.put("localTime", SimpleDateFormat("hh:mm a", Locale.getDefault()).format(now))
        snapshot.put("localDate", SimpleDateFormat("EEEE, d MMM yyyy", Locale.getDefault()).format(now))
        snapshot.put("batteryPercent", readBatteryPercent())

        val contactsArr = JSONArray()
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
            val seen = LinkedHashSet<String>()
            runCatching {
                context.contentResolver.query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                    arrayOf(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME),
                    null,
                    null,
                    null
                )?.use { cursor ->
                    while (cursor.moveToNext() && seen.size < 30) {
                        val name = cursor.getString(0)?.trim().orEmpty()
                        if (name.isNotBlank()) seen.add(name)
                    }
                }
            }
            for (name in seen) contactsArr.put(name)
        }
        snapshot.put("contacts", contactsArr)

        val unreadArr = JSONArray()
        val unread = AssistantNotificationListenerService.getUnreadMessages()
        for (msg in unread.take(6)) {
            unreadArr.put(JSONObject().apply {
                put("app", msg.appLabel)
                put("sender", msg.sender.take(48))
                put("text", msg.body.take(120))
            })
        }
        snapshot.put("unreadNotifications", unreadArr)
        snapshot.put("notesCount", productivityStore.loadNotes(null).size)

        val remindersArr = JSONArray()
        for (r in getSavedReminders().take(5)) remindersArr.put(r.take(80))
        snapshot.put("reminders", remindersArr)
        snapshot.put("longTermMemories", vault.memoriesSnapshotArray())
        snapshot.put("monthlyExpensesSummary", vault.summarizeExpenses("month"))
        snapshot.put("habitsSummary", vault.habitStatusSummary())
        return snapshot
    }

    fun extractYoutubeQueryFromAiPlan(plan: AiBrainResponse): String? {
        val musicAction = plan.actions.firstOrNull { it.type == "play_music" } ?: return null
        if (musicAction.source.equals("offline", ignoreCase = true)) return null
        val q = musicAction.query.ifBlank {
            detectHindiMoodQuery(musicAction.mood.lowercase(Locale.ROOT))?.second ?: musicAction.mood
        }.trim()
        return q.ifBlank { null }
    }

    /**
     * Executes an Online AI Brain plan natively on the Android phone (supporting single actions,
     * multi-step actions, live grounded answers, and natural conversational replies).
     */
    fun executeAiPlan(plan: AiBrainResponse, resolvedYoutubeUrl: String? = null): JarvisActionOutput {
        // Auto-learn personal facts casually shared by the user in natural conversation
        if (plan.autoMemories.isNotEmpty()) {
            val existing = personalVault.listMemories()
            for (autoMem in plan.autoMemories) {
                val alreadySaved = existing.any {
                    it.key.equals(autoMem.key, ignoreCase = true) ||
                        it.fact.equals(autoMem.fact, ignoreCase = true)
                }
                if (!alreadySaved) {
                    personalVault.saveMemory(autoMem.key, autoMem.fact, autoMem.category)
                }
            }
        }

        if (plan.actions.isEmpty()) {
            val reply = plan.spokenReply.trim()
            if (reply.isNotBlank()) lastSpokenResponse = reply
            return JarvisActionOutput(
                spokenText = reply,
                statusBadge = plan.statusBadge.ifBlank { "AI · Assistant" },
                success = true,
                autoListenFollowUp = plan.needsFollowUpMic,
                quickReplies = plan.quickReplies
            )
        }

        val results = mutableListOf<JarvisActionOutput>()
        for (action in plan.actions) {
            results.add(executeSingleAiAction(action, resolvedYoutubeUrl))
        }

        // If any action triggered an interactive follow-up (e.g. Dual-SIM selection, Draft confirm, Camera Vision, or Translator), surface it cleanly!
        val special = results.firstOrNull {
            it.autoListenFollowUp || it.requestsCameraVision || it.requestsTranslationText.isNotBlank()
        }
        if (special != null) {
            val spoken = if (special.requestsCameraVision || special.requestsTranslationText.isNotBlank()) {
                plan.spokenReply.ifBlank { special.spokenText }
            } else {
                special.spokenText
            }
            val finalOut = special.copy(spokenText = spoken)
            lastSpokenResponse = finalOut.spokenText
            return finalOut
        }

        val failed = results.firstOrNull { !it.success }
        if (failed != null && results.size == 1) {
            lastSpokenResponse = failed.spokenText
            return failed
        }

        // For actions that read real live device data (health, notes, reminders, notifications, briefing, memories, expenses, habits), combine the actual data cleanly!
        val dataReadTypes = setOf(
            "phone_health",
            "read_notifications",
            "read_notes",
            "read_reminders",
            "morning_briefing",
            "recall_memory",
            "expense_summary",
            "track_habit"
        )
        val containsDataRead = plan.actions.any { it.type in dataReadTypes }

        val finalSpoken = when {
            containsDataRead -> {
                val prefix = profileManager.load().greetingPrefix
                val combined = results.joinToString(" ") { r ->
                    if (prefix.isNotBlank()) r.spokenText.removePrefix("$prefix, ").trim() else r.spokenText
                }
                profileManager.formatReply(combined)
            }
            failed != null -> {
                "${plan.spokenReply} ${failed.spokenText.removePrefix("${profileManager.load().greetingPrefix}, ").trim()}"
            }
            else -> plan.spokenReply
        }

        if (finalSpoken.isNotBlank()) lastSpokenResponse = finalSpoken

        return JarvisActionOutput(
            spokenText = finalSpoken,
            statusBadge = plan.statusBadge.ifBlank { results.last().statusBadge },
            success = results.all { it.success },
            autoListenFollowUp = plan.needsFollowUpMic,
            quickReplies = if (plan.quickReplies.isNotEmpty()) plan.quickReplies else results.last().quickReplies
        )
    }

    private fun executeSingleAiAction(action: AiPlannedAction, resolvedYoutubeUrl: String?): JarvisActionOutput {
        return when (action.type) {
            "call" -> {
                val simPart = when (action.simHint.lowercase(Locale.ROOT)) {
                    "sim1", "1", "personal" -> " sim 1"
                    "sim2", "2", "office" -> " sim 2"
                    else -> ""
                }
                val spkPart = if (action.speakerphone) " on speaker" else ""
                val cmd = "call ${action.target}$simPart$spkPart".trim()
                handleCall(cmd, cmd.lowercase(Locale.ROOT))
            }
            "redial" -> {
                tryHandleRedialOrCallback("redial") ?: fail("Pichla number call log me nahi mila.", "Redial")
            }
            "whatsapp" -> {
                val msg = action.message.ifBlank { "Hello" }
                handleWhatsApp("whatsapp ${action.target} $msg".trim())
            }
            "sms" -> {
                val msg = action.message.ifBlank { "Hello" }
                handleSms("sms ${action.target} $msg".trim())
            }
            "email" -> {
                val emailAddress = if (action.target.contains("@")) {
                    action.target
                } else if (action.target.isNotBlank()) {
                    findEmailByContactName(action.target)
                } else {
                    null
                }
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:${emailAddress.orEmpty()}")).apply {
                    if (action.subject.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, action.subject)
                    if (action.message.isNotBlank()) putExtra(Intent.EXTRA_TEXT, action.message)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                runCatching {
                    context.startActivity(intent)
                    ok("Email compose screen khol di hai.", "AI · Email")
                }.getOrElse {
                    fail("Email app open nahi ho paya.", "Email Error")
                }
            }
            "open_app" -> handleOpenApp("open ${action.appName.lowercase(Locale.ROOT)}")
            "play_music" -> {
                val wantsOffline = action.source.equals("offline", ignoreCase = true) || !isNetworkAvailable()
                val query = action.query.trim()
                val mood = action.mood.trim()
                val label = query.ifBlank { mood.ifBlank { "Music" } }
                if (wantsOffline) {
                    playOfflineSongOrFallback(query = query.ifBlank { null }, moodHint = mood.ifBlank { null })
                } else if (!resolvedYoutubeUrl.isNullOrBlank()) {
                    launchResolvedYouTubeOrSearch(label, resolvedYoutubeUrl)
                } else {
                    val searchTerm = query.ifBlank {
                        detectHindiMoodQuery(mood.lowercase(Locale.ROOT))?.second ?: mood.ifBlank { "latest hindi songs" }
                    }
                    launchYouTubeSearch(searchTerm, label)
                }
            }
            "media_control" -> {
                val cmd = when (action.mode.lowercase(Locale.ROOT)) {
                    "pause", "stop" -> "pause music"
                    "next" -> "next song"
                    "previous", "prev" -> "previous song"
                    "volume_up" -> "volume up"
                    "volume_down" -> "volume down"
                    else -> "play music"
                }
                handleMediaControl(cmd, cmd)
            }
            "video_record" -> {
                if (action.enabled == false) {
                    val stopped = JarvisVideoRecorderActivity.stopActive(context)
                    if (stopped) ok("Video recording stop aur save kar di hai.", "Video Saved")
                    else ok("Abhi koi active video recording nahi chal rahi thi.", "No Active REC")
                } else {
                    handleVideoRecord(if (action.frontCamera) "front video record" else "video record")
                }
            }
            "selfie_or_photo" -> handleSelfieOrPhoto(if (action.frontCamera) "selfie" else "photo lo")
            "audio_record" -> handleAudioRecord()
            "torch" -> {
                val r = hardwareController.setFlashlight(action.enabled ?: true)
                JarvisActionOutput(profileManager.formatReply(r.spokenText), r.statusBadge, r.success)
            }
            "dnd" -> {
                val r = hardwareController.setDoNotDisturb(action.enabled ?: true)
                JarvisActionOutput(profileManager.formatReply(r.spokenText), r.statusBadge, r.success)
            }
            "ringer" -> {
                val ringerMode = when (action.mode.lowercase(Locale.ROOT)) {
                    "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
                    "normal", "ring" -> AudioManager.RINGER_MODE_NORMAL
                    else -> AudioManager.RINGER_MODE_SILENT
                }
                val r = hardwareController.setRingerMode(ringerMode)
                JarvisActionOutput(profileManager.formatReply(r.spokenText), r.statusBadge, r.success)
            }
            "brightness" -> {
                val pct = action.percent ?: when (action.mode.lowercase(Locale.ROOT)) {
                    "low", "dim" -> 22
                    "high", "full", "max" -> 100
                    else -> 60
                }
                val r = hardwareController.setBrightnessPercent(pct.coerceIn(10, 100))
                JarvisActionOutput(profileManager.formatReply(r.spokenText), r.statusBadge, r.success)
            }
            "volume" -> {
                val r = when (action.mode.lowercase(Locale.ROOT)) {
                    "mute" -> hardwareController.setMuteState(true)
                    "unmute" -> hardwareController.setMuteState(false)
                    "max", "full" -> hardwareController.setMediaVolumePercent(100)
                    "up" -> {
                        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                        return ok("Volume badha diya hai.", "Volume Up")
                    }
                    "down" -> {
                        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
                        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                        return ok("Volume kam kar diya hai.", "Volume Down")
                    }
                    else -> hardwareController.setMediaVolumePercent((action.percent ?: 60).coerceIn(0, 100))
                }
                JarvisActionOutput(profileManager.formatReply(r.spokenText), r.statusBadge, r.success)
            }
            "auto_rotate" -> {
                val r = hardwareController.setAutoRotate(action.enabled ?: true)
                JarvisActionOutput(profileManager.formatReply(r.spokenText), r.statusBadge, r.success)
            }
            "open_settings" -> {
                val r = when (action.panel.lowercase(Locale.ROOT)) {
                    "wifi", "wi-fi" -> hardwareController.openWifiPanel(action.enabled == false)
                    "bluetooth" -> hardwareController.openBluetoothSettings()
                    "hotspot" -> hardwareController.openSystemSettingsPanel(Settings.ACTION_WIRELESS_SETTINGS, "Hotspot settings khol di hain.", "Hotspot")
                    "location", "gps" -> hardwareController.openSystemSettingsPanel(Settings.ACTION_LOCATION_SOURCE_SETTINGS, "Location settings khol di hain.", "Location")
                    "airplane", "flight" -> hardwareController.openSystemSettingsPanel(Settings.ACTION_AIRPLANE_MODE_SETTINGS, "Airplane Mode settings khol di hain.", "Airplane")
                    "battery" -> hardwareController.openSystemSettingsPanel(Settings.ACTION_BATTERY_SAVER_SETTINGS, "Battery settings khol di hain.", "Battery")
                    "display" -> hardwareController.openSystemSettingsPanel(Settings.ACTION_DISPLAY_SETTINGS, "Display settings khol di hain.", "Display")
                    "sound" -> hardwareController.openSystemSettingsPanel(Settings.ACTION_SOUND_SETTINGS, "Sound settings khol di hain.", "Sound")
                    else -> hardwareController.openSystemSettingsPanel(Settings.ACTION_SETTINGS, "Settings khol di hain.", "Settings")
                }
                JarvisActionOutput(profileManager.formatReply(r.spokenText), r.statusBadge, r.success)
            }
            "phone_health" -> {
                val r = hardwareController.readPhoneHealthSummary()
                JarvisActionOutput(profileManager.formatReply(r.spokenText), r.statusBadge, r.success)
            }
            "set_alarm" -> {
                val hour = (action.hour24 ?: 7).coerceIn(0, 23)
                val minute = (action.minute ?: 0).coerceIn(0, 59)
                val label = action.label.ifBlank { "Jarvis Alarm" }
                val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                    putExtra(AlarmClock.EXTRA_HOUR, hour)
                    putExtra(AlarmClock.EXTRA_MINUTES, minute)
                    putExtra(AlarmClock.EXTRA_MESSAGE, label)
                    putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                runCatching {
                    context.startActivity(intent)
                    val formatted = String.format(Locale.US, "%02d:%02d", hour, minute)
                    ok("$formatted ka alarm ($label) set kar diya hai.", "Alarm $formatted")
                }.getOrElse { fail("Alarm set nahi ho paya.", "Alarm Error") }
            }
            "set_timer" -> {
                val secs = (action.seconds ?: 300).coerceAtLeast(5)
                val label = action.label.ifBlank { "Jarvis Timer" }
                val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                    putExtra(AlarmClock.EXTRA_LENGTH, secs)
                    putExtra(AlarmClock.EXTRA_MESSAGE, label)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                runCatching {
                    context.startActivity(intent)
                    ok("Timer set kar diya hai.", "Timer Set")
                }.getOrElse { fail("Timer open nahi ho paya.", "Timer Error") }
            }
            "add_reminder" -> {
                val text = listOf(action.message, action.label).filter { it.isNotBlank() }.joinToString(" — ")
                if (text.isBlank()) fail("Reminder ke liye details nahi mili.", "Need Reminder")
                else {
                    val current = getSavedReminders().toMutableList()
                    current.add(0, text)
                    remindersPrefs.edit().putString("items", current.take(15).joinToString("||")).apply()
                    ok("Reminder save kar diya: $text", "Reminder Saved")
                }
            }
            "read_reminders" -> handleReminder("show reminders", "show reminders")
            "add_note" -> {
                val content = action.message.ifBlank { action.label }.trim()
                val cat = action.category.lowercase(Locale.ROOT).takeIf { it in listOf("shopping", "todo", "note") } ?: "note"
                if (content.isBlank()) fail("Note ka text nahi mila.", "Need Note")
                else {
                    productivityStore.addNote(content, cat)
                    ok("Note save kar diya: $content", "Note Saved")
                }
            }
            "read_notes" -> {
                val cat = action.category.lowercase(Locale.ROOT).takeIf { it in listOf("shopping", "todo", "note") }
                val items = productivityStore.loadNotes(cat)
                if (items.isEmpty()) ok("Abhi koi saved note nahi hai.", "0 Notes")
                else ok("Aapki list me ${items.size} items hain: ${items.take(5).joinToString(", ") { it.content }}.", "${items.size} Notes")
            }
            "clear_notes" -> {
                val cat = action.category.lowercase(Locale.ROOT).takeIf { it in listOf("shopping", "todo", "note") }
                productivityStore.clearNotes(cat)
                ok("Saved notes clear kar diye hain.", "Notes Cleared")
            }
            "navigate" -> {
                val q = action.query.ifBlank { action.target }.trim()
                if (q.isBlank()) fail("Kahan jaana hai wo jagah nahi mili.", "Need Place")
                else if (action.nearby) {
                    val launched = productivityStore.launchNearbyPlacesSearch(q)
                    if (launched) ok("Google Maps par paas me $q dikha raha hoon.", "Nearby: $q")
                    else fail("Google Maps open nahi ho paya.", "Maps Error")
                } else {
                    val launched = productivityStore.launchGoogleMapsNavigation(q)
                    if (launched) ok("Google Maps par $q ka rasta khol raha hoon.", "Maps · $q")
                    else fail("Google Maps open nahi ho paya.", "Maps Error")
                }
            }
            "web_search" -> {
                val q = action.query.trim()
                if (q.isBlank()) fail("Kya search karna hai?", "Need Query")
                else {
                    val enc = URLEncoder.encode(q, "UTF-8")
                    when (action.platform.lowercase(Locale.ROOT)) {
                        "amazon" -> {
                            openUrlSafe("https://www.amazon.in/s?k=$enc")
                            ok("Amazon par $q search kar raha hoon.", "Amazon")
                        }
                        "flipkart" -> {
                            openUrlSafe("https://www.flipkart.com/search?q=$enc")
                            ok("Flipkart par $q search kar raha hoon.", "Flipkart")
                        }
                        "playstore" -> {
                            val okPlay = runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=${Uri.encode(q)}&c=apps")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                                true
                            }.getOrDefault(false)
                            if (!okPlay) openUrlSafe("https://play.google.com/store/search?q=$enc&c=apps")
                            ok("Play Store par $q khol raha hoon.", "Play Store")
                        }
                        "youtube" -> {
                            openUrlSafe("https://www.youtube.com/results?search_query=$enc", preferredPkg = "com.google.android.youtube")
                            ok("YouTube par $q search kar raha hoon.", "YouTube")
                        }
                        else -> {
                            openUrlSafe("https://www.google.com/search?q=$enc")
                            ok("Google par $q search kar raha hoon.", "Google Search")
                        }
                    }
                }
            }
            "read_notifications" -> {
                val filterWord = when (action.category.lowercase(Locale.ROOT)) {
                    "gmail", "email", "mail" -> "read mail"
                    "whatsapp" -> "read whatsapp"
                    "sms" -> "read sms"
                    else -> "read notifications"
                }
                handleReadInbox(filterWord)
            }
            "reply_notification" -> {
                val body = action.message.trim()
                if (body.isBlank()) fail("Reply text nahi mila.", "Need Reply")
                else handleNotificationReply("${action.target} ko reply karo $body", "${action.target} ko reply karo $body".lowercase(Locale.ROOT))
            }
            "morning_briefing" -> handleMorningBriefing()
            "clipboard_copy" -> {
                val text = action.message.ifBlank { action.query }.trim()
                if (text.isBlank()) fail("Copy karne ke liye text nahi mila.", "Copy Error")
                else {
                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("Jarvis Copy", text))
                    ok("Clipboard me copy kar diya hai.", "Copied")
                }
            }
            "share_text" -> {
                val text = action.message.ifBlank { action.query }.trim()
                if (text.isBlank()) fail("Share karne ke liye text nahi mila.", "Share Error")
                else {
                    val sendIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, text)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    runCatching { context.startActivity(Intent.createChooser(sendIntent, "Share via Jarvis").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    ok("Share options khol diye hain.", "Share")
                }
            }
            "smart_routine" -> {
                val r = action.routine.lowercase(Locale.ROOT)
                when (r) {
                    "sleep", "night", "bedtime" -> {
                        hardwareController.setDoNotDisturb(true)
                        hardwareController.setBrightnessPercent(15)
                        hardwareController.setFlashlight(false)
                        ok("Sleep mode ON kar diya — DND active, brightness dim aur torch off.", "Sleep Mode")
                    }
                    "office", "meeting", "work" -> {
                        hardwareController.setRingerMode(AudioManager.RINGER_MODE_VIBRATE)
                        hardwareController.setDoNotDisturb(true)
                        ok("Office mode ON — phone vibrate aur DND active kar diya.", "Office Mode")
                    }
                    "driving", "car" -> {
                        hardwareController.setRingerMode(AudioManager.RINGER_MODE_NORMAL)
                        hardwareController.setMediaVolumePercent(85)
                        ok("Driving mode ON — volume 85% aur hands-free mode ready hai.", "Driving Mode")
                    }
                    "gym", "workout" -> {
                        hardwareController.setMediaVolumePercent(90)
                        launchYouTubeSearch("hindi motivational workout gym songs", "Workout Hindi")
                    }
                    "study", "focus" -> {
                        hardwareController.setDoNotDisturb(true)
                        hardwareController.setRingerMode(AudioManager.RINGER_MODE_SILENT)
                        ok("Study focus mode ON — DND aur silent mode active kar diya.", "Study Mode")
                    }
                    else -> ok("Routine execute kar diya hai.", "Routine")
                }
            }
            "emergency_sos" -> tryHandleEmergencySos("emergency sos") ?: ok("Emergency dialer open kar diya hai.", "Emergency SOS")
            "camera_vision" -> JarvisActionOutput(
                spokenText = profileManager.formatReply("Camera khol raha hoon — photo click karein, main dekh kar bataunga."),
                statusBadge = "AI · Camera Vision",
                success = true,
                requestsCameraVision = true,
                visionPrompt = action.query.ifBlank { "Is photo mein kya hai? Clearly samjhao." }
            )
            "remember_fact" -> {
                val fact = action.message.ifBlank { action.query }.trim()
                if (fact.isBlank()) fail("Yaad rakhne ke liye baat nahi mili.", "Need Fact")
                else {
                    val saved = vault.rememberFact(action.label, fact, action.category)
                    ok("Hamesha ke liye yaad rakh liya: ${saved.fact}.", "Memory Saved")
                }
            }
            "recall_memory" -> {
                val matches = vault.recallMemories(action.query)
                if (matches.isEmpty()) ok("Is baare me koi saved memory nahi mili.", "No Memory")
                else ok("Mujhe yaad hai: ${matches.take(3).joinToString(". ") { it.fact }}.", "Memory Recalled")
            }
            "forget_memory" -> {
                val removed = vault.forgetMemory(action.query.ifBlank { action.label })
                if (removed != null) ok("\"${removed.key}\" memory se hata diya hai.", "Memory Deleted")
                else ok("Hataane ke liye koi matching memory nahi mili.", "Not Found")
            }
            "schedule_reminder" -> {
                val title = action.message.ifBlank { action.label }.trim()
                if (title.isBlank()) fail("Reminder me kya yaad dilana hai?", "Need Title")
                else {
                    val dueMs = vault.computeDueTimeMs(action.delayMinutes, action.hour24, action.minute)
                    vault.scheduleSpeakingReminder(title, dueMs)
                    val timeLabel = SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date(dueMs))
                    ok("$timeLabel par main aapko bolkar yaad dila dunga: $title.", "Speaking Reminder")
                }
            }
            "translate" -> JarvisActionOutput(
                spokenText = profileManager.formatReply("Translate kar raha hoon..."),
                statusBadge = "AI · Translator",
                success = true,
                requestsTranslationText = action.message.ifBlank { action.query },
                requestsTranslationTargetLang = action.targetLanguage.ifBlank { action.target.ifBlank { "English" } }
            )
            "log_expense" -> {
                val amt = action.amount ?: 0.0
                if (amt <= 0.0) fail("Kharcha kitne rupaye ka hai, number boliye.", "Need Amount")
                else {
                    val entry = vault.logExpense(amt, action.category, action.message.ifBlank { action.label })
                    val amtStr = if (entry.amount % 1.0 == 0.0) entry.amount.toInt().toString() else String.format(Locale.US, "%.2f", entry.amount)
                    ok("$amtStr rupaye (${entry.note}) aapke ${entry.category} kharche me note kar liye hain.", "Expense ₹$amtStr")
                }
            }
            "expense_summary" -> {
                val summary = vault.summarizeExpenses(action.mode.ifBlank { "month" })
                ok(summary, "Expense Summary")
            }
            "track_habit" -> {
                val mode = action.mode.lowercase(Locale.ROOT)
                val habitName = action.label.ifBlank { action.message }.trim()
                when (mode) {
                    "done", "complete" -> {
                        val h = vault.markHabitDone(habitName.ifBlank { "Daily Habit" })
                        ok("Shabash! \"${h.name}\" aaj ke liye complete mark kar diya — streak ab ${h.streak} din hai.", "Streak ${h.streak}d")
                    }
                    "add", "create" -> {
                        val h = vault.addHabit(habitName.ifBlank { "Daily Habit" })
                        ok("\"${h.name}\" ko aapki daily habits list me add kar diya hai.", "Habit Added")
                    }
                    else -> ok(vault.habitStatusSummary(), "Daily Habits")
                }
            }
            "draft_message" -> {
                val channel = action.category.lowercase(Locale.ROOT).takeIf { it in setOf("email", "whatsapp", "sms") } ?: "whatsapp"
                val draftBody = action.message.trim()
                if (draftBody.isBlank()) {
                    fail("Draft banane ke liye message details nahi mili.", "Draft Error")
                } else {
                    pendingPrompt = PendingPrompt.AwaitingDraftConfirm(
                        channel = channel,
                        target = action.target,
                        subject = action.subject,
                        message = draftBody
                    )
                    JarvisActionOutput(
                        spokenText = profileManager.formatReply("Maine ${action.target.ifBlank { channel }} ke liye draft bana diya hai: \"$draftBody\". Kya main yeh bhej doon?"),
                        statusBadge = "Confirm Draft · ${channel.uppercase(Locale.ROOT)}",
                        success = true,
                        autoListenFollowUp = true,
                        quickReplies = listOf("Haan bhej do", "Cancel karo")
                    )
                }
            }
            else -> ok("", "AI · Assistant")
        }
    }

    fun execute(rawUtterance: String, allowCustomRules: Boolean = true): JarvisActionOutput {
        val out = executeInternal(rawUtterance, allowCustomRules, allowCompoundSplit = true)
        if (out.spokenText.isNotBlank()) {
            lastSpokenResponse = out.spokenText
        }
        return out
    }

    private fun executeInternal(
        rawUtterance: String,
        allowCustomRules: Boolean,
        allowCompoundSplit: Boolean
    ): JarvisActionOutput {
        val cleaned = HinglishNaturalUnderstanding.normalize(rawUtterance)
        if (cleaned.isEmpty()) {
            return ok("Haan boliye, main sun raha hoon.", "Ready")
        }

        // 0. Resolve active multi-turn conversational follow-ups (Dual-SIM choice / Music Mood)
        val activePrompt = pendingPrompt
        if (activePrompt != null) {
            val lowerReply = cleaned.lowercase(Locale.ROOT)
            if (lowerReply in listOf("cancel", "nahi", "no", "stop", "chhodo", "rehne do")) {
                pendingPrompt = null
                return ok("Theek hai, cancel kar diya.", "Cancelled")
            }
            // If user starts a brand-new unrelated command, break out of the pending prompt instead of getting stuck
            val looksLikeNewCommand = Regex(
                "\\b(hey\\s+jarvis|jarvis|torch|flashlight|video|selfie|photo|camera|whatsapp|sms|alarm|timer|battery|health|brightness|volume|wifi|wi-fi|bluetooth|dnd|silent|open\\s+|kholo|play\\s+store|amazon|flipkart|google|youtube\\s+par|paas\\s+me|navigate|rasta|emergency|sos|joke|call\\s+)\\b"
            ).containsMatchIn(lowerReply)
            if (looksLikeNewCommand) {
                pendingPrompt = null
            } else {
                when (activePrompt) {
                    is PendingPrompt.AwaitingSim -> return resolveSimReply(activePrompt, lowerReply)
                    is PendingPrompt.AwaitingMusicMood -> return resolveMusicMoodReply(activePrompt, cleaned, lowerReply)
                    is PendingPrompt.AwaitingDraftConfirm -> return resolveDraftConfirmReply(activePrompt, lowerReply)
                }
            }
        }

        // Offline Personal Vault commands (Long-Term Memory, Expenses, Habits, Speaking Reminders & Camera Vision trigger)
        tryHandleOfflineVault(cleaned, cleaned.lowercase(Locale.ROOT))?.let { return it }

        if (allowCustomRules) {
            val customMatch = customTriggerStore.match(cleaned)
            if (customMatch != null) {
                return executeCustomRule(customMatch.rule)
            }
        }

        val rawLower = cleaned.lowercase(Locale.ROOT)
        val wakeMatch = Regex("^(hey\\s+|ok\\s+|okay\\s+|hello\\s+|hi\\s+|suno\\s+)?(jarvis|jarvish|jarves|jarviz|jarvs|charvis|garvis|javis|friday)[,!?.\\s]*")
            .find(rawLower)
        val lower = if (wakeMatch != null) {
            rawLower.removeRange(wakeMatch.range).trim()
        } else {
            rawLower
        }
        val cleanedNoWake = if (wakeMatch != null) {
            cleaned.substring(wakeMatch.range.last + 1).trim()
        } else {
            cleaned
        }

        // Compound multi-command execution ("Torch on karo aur brightness full karo")
        if (allowCompoundSplit && lower.isNotBlank()) {
            val subCommands = HinglishNaturalUnderstanding.splitCompoundCommands(cleanedNoWake)
            if (subCommands.size > 1) {
                val results = subCommands.map { sub ->
                    executeInternal(sub, allowCustomRules = allowCustomRules, allowCompoundSplit = false)
                }
                val combinedText = results.joinToString(" ") { r ->
                    r.spokenText.removePrefix("${profileManager.load().greetingPrefix}, ").trim()
                }
                val allOk = results.all { it.success }
                return JarvisActionOutput(
                    spokenText = profileManager.formatReply(combinedText),
                    statusBadge = "${results.size} Actions Done",
                    success = allOk
                )
            }
        }

        // Wake-word only ("Hey Jarvis") -> immediately says "Yes Boss, bataiye" and listens for command!
        if (wakeMatch != null && lower.isEmpty()) {
            val ack = profileManager.load().greetingPrefix.ifBlank { "Yes Boss" }
            return JarvisActionOutput(
                spokenText = "$ack, bataiye",
                statusBadge = "Yes Boss · Listening",
                success = true,
                autoListenFollowUp = true,
                quickReplies = listOf("Call Ram", "Video record karo", "Play the music", "Notifications padh ke batao")
            )
        }

        if (lower.isEmpty() || lower in listOf("hello", "hi", "namaste", "suno", "sun rahe ho")) {
            val ack = profileManager.load().greetingPrefix.ifBlank { "Yes Boss" }
            return JarvisActionOutput(
                spokenText = "$ack, bataiye kya kaam karna hai?",
                statusBadge = "Listening",
                success = true,
                autoListenFollowUp = true
            )
        }

        // 0B. Repeat Last Reply ("Dobara bolo" / "Repeat")
        if (Regex("^(repeat|dobara\\s+bolo|phir\\s+se\\s+bolo|kya\\s+bola|repeat\\s+that|say\\s+again)$").matches(lower)) {
            val prev = lastSpokenResponse
            return if (prev.isNotBlank()) {
                JarvisActionOutput(spokenText = prev, statusBadge = "Repeated", success = true)
            } else {
                ok("Abhi maine koi pichla jawab nahi diya hai.", "Nothing to Repeat")
            }
        }

        // 0C. Interactive Capability Guide ("Help" / "Kya kar sakte ho" / "Commands batao")
        if (Regex("\\b(help|commands?\\s+batao|kya\\s+kar\\s+sakte|what\\s+can\\s+you\\s+do|features?\\s+batao)\\b").containsMatchIn(lower)) {
            return JarvisActionOutput(
                spokenText = profileManager.formatReply(
                    "Main calls, redial, WhatsApp, SMS, email, auto video recording, selfie, audio memo, YouTube aur offline songs, torch, DND, volume, brightness, math calculator, unit converter, Amazon/Flipkart/YouTube search, nearby maps, notes, alarms, aur smart routines chala sakta hoon. Ek saath 2 commands 'aur' bolkar bhi de sakte hain!"
                ),
                statusBadge = "25+ Voice Commands",
                success = true,
                quickReplies = listOf("Torch on karo aur brightness full karo", "250 plus 480 kitna hota hai", "Paas me petrol pump dikhao", "Phone health batao", "Selfie lo", "Ek joke sunao")
            )
        }

        // 1A. Video Recording Stop ("Video stop karo" / "Recording band karo")
        if (isVideoStopIntent(lower)) {
            return if (JarvisVideoRecorderActivity.stopActive(context)) {
                ok("Video recording band karke Gallery me save kar diya hai.", "Video Saved")
            } else {
                ok("Abhi koi video recording chal nahi rahi hai.", "Not Recording")
            }
        }

        // 1A-2. Auto-Start Video Recording ("Video record karo" / "Front camera se video banao")
        if (isVideoRecordIntent(lower)) {
            return handleVideoRecord(lower)
        }

        // 1A-3. Audio / Voice Memo Recording ("Audio record karo" / "Voice memo banao")
        if (isAudioRecordIntent(lower)) {
            return handleAudioRecord()
        }

        // 1B. Selfie & Photo Capture ("Selfie lo" / "Photo khicho" / "Camera open karo")
        if (isSelfieOrPhotoIntent(lower)) {
            return handleSelfieOrPhoto(lower)
        }
        if (isCameraLaunchIntent(lower)) {
            return handleOpenCamera()
        }

        // 1B-2. Multi-Step Smart Routines (Good Morning, Office Focus, Driving Mode, Good Night)
        tryExecuteSmartRoutine(lower)?.let { return it }

        // 1C. Offline Device & Hardware Controls (Torch, DND, Ringer, Brightness, Volume, Mute, Auto-Rotate, Settings, Storage/RAM Health)
        hardwareController.tryHandleCommand(lower)?.let { hw ->
            return JarvisActionOutput(
                spokenText = profileManager.formatReply(hw.spokenText),
                statusBadge = hw.statusBadge,
                success = hw.success
            )
        }

        // 1D. Notes, Shopping List (Add/Read/Clear/Delete/Search) & Calendar Events
        tryHandleProductivity(cleanedNoWake, lower)?.let { return it }

        // 1E. Turn-by-Turn Google Maps Navigation & Nearby Places Search
        tryHandleNearbyPlaces(cleanedNoWake, lower)?.let { return it }
        tryHandleNavigation(cleanedNoWake)?.let { return it }

        // 1F. Emergency SOS Helper ("Emergency help" / "SOS" / "Police / Ambulance number")
        tryHandleEmergencySos(lower)?.let { return it }

        // 1G. Clipboard Copy & Quick Share ("Copy karo ..." / "Share karo ...")
        tryHandleClipboardOrShare(cleanedNoWake, lower)?.let { return it }

        // 1H. Quick Voice Search on YouTube, Google, Play Store, Amazon & Flipkart
        tryHandleWebOrAppSearch(cleanedNoWake, lower)?.let { return it }

        // 1I. Offline Voice Calculator & Unit Converter
        HinglishNaturalUnderstanding.tryConvertUnits(cleanedNoWake)?.let { (msg, badge) ->
            return ok(msg, badge)
        }
        HinglishNaturalUnderstanding.tryEvaluateMath(cleanedNoWake)?.let { (msg, badge) ->
            return ok(msg, badge)
        }

        // 1J. Contact Phone Number Lookup ("Mom ka number batao")
        tryHandleContactNumberLookup(cleanedNoWake, lower)?.let { return it }

        // 1K. Redial Last Call / Call Back Missed Call
        tryHandleRedialOrCallback(lower)?.let { return it }

        // 1L. Quick Email Compose ("Email bhejo Rahul ko ...")
        tryHandleEmailCompose(cleanedNoWake, lower)?.let { return it }

        // 1M. Show Alarms / Timers ("Alarms dikhao" / "Timers dikhao")
        tryHandleShowClockPanels(lower)?.let { return it }

        // 2. Notification Readout vs Privacy-First Pending Check
        if (isExplicitReadNotificationIntent(lower)) {
            return handleReadInbox(lower)
        }
        if (isNotificationSourceQuery(lower)) {
            return handleNotificationSourcesOnly()
        }
        if (isPendingNotificationCheck(lower)) {
            return handlePendingNotificationCheck()
        }

        // 3. Morning Briefing
        if (lower.contains("briefing") || lower.contains("subah ka update") || lower.contains("daily update")) {
            return handleMorningBriefing()
        }

        // 4. Voice Reply to latest or named unread notification via RemoteInput
        if (lower.contains("reply") || lower.contains("jawab do") || lower.contains("jawab bhejo")) {
            return handleNotificationReply(cleaned, lower)
        }

        // 5. Read Unread Emails / WhatsApp / SMS / Messages
        if (isReadInboxIntent(lower)) {
            return handleReadInbox(lower)
        }

        // 6. Phone Call (Dual-SIM conversational flow: asks Personal or Office SIM)
        if (isCallIntent(lower)) {
            return handleCall(cleaned, lower)
        }

        // 7. WhatsApp Message (do not hijack "WhatsApp open karo" / "WhatsApp khol do")
        if (!isOpenAppIntent(lower) &&
            (lower.startsWith("whatsapp ") || lower.contains("whatsapp bhejo") || lower.contains("whatsapp karo"))
        ) {
            return handleWhatsApp(cleaned)
        }

        // 8. Send SMS (do not hijack "SMS open karo")
        if (!isOpenAppIntent(lower) &&
            (lower.startsWith("sms ") || lower.startsWith("send sms ") || lower.contains("message bhejo"))
        ) {
            return handleSms(cleaned)
        }

        // 9. Alarm & Timer
        if (lower.contains("alarm")) {
            return handleSetAlarm(lower)
        }
        if (lower.contains("timer")) {
            return handleSetTimer(lower)
        }

        // 10. Reminders
        if (lower.contains("remind") || lower.contains("yaad dilana") || lower.contains("reminder")) {
            return handleReminder(cleaned, lower)
        }

        // 11. Mood-based Online YouTube & Offline Hindi Music + Media Controls
        if (isMediaIntent(lower)) {
            return handleMediaControl(cleaned, lower)
        }

        // 12. Open Installed App (supports "open YouTube", "YouTube open karo", "WhatsApp khol do", etc.)
        if (isOpenAppIntent(lower)) {
            return handleOpenApp(lower)
        }

        // 13. Time, Date, Battery
        if (lower.contains("time") || lower.contains("kitne baje") || lower.contains("samay")) {
            val timeStr = SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date())
            return ok("Abhi $timeStr baj rahe hain.", "Time")
        }
        if (lower.contains("date") || lower.contains("aaj kya tarikh") || lower.contains("din kya") || lower.contains("kaunsa din")) {
            val dateStr = SimpleDateFormat("EEEE, d MMMM yyyy", Locale.getDefault()).format(Date())
            return ok("Aaj $dateStr hai.", "Date")
        }
        if (lower.contains("battery")) {
            val pct = readBatteryPercent()
            return ok("Phone ki battery abhi $pct percent hai.", "Battery $pct%")
        }

        // 14. Fun, Coin Toss, Dice Roll, Jokes, Motivation & Natural Small-Talk
        HinglishNaturalUnderstanding.tryFunOrSmallTalk(lower, profileManager.assistantDisplayName())?.let { (msg, badge) ->
            return ok(msg, badge)
        }

        return JarvisActionOutput(
            spokenText = profileManager.formatReply(
                "Maine suna: $cleanedNoWake. Aap 'Help' bolkar sab commands dekh sakte hain — jaise Call Ram, Redial, Selfie lo, 250 plus 480, Amazon par shoes search karo, ya Paas me ATM dikhao."
            ),
            statusBadge = "Jarvis Help",
            success = true,
            quickReplies = listOf("Help", "Phone health batao", "Selfie lo", "Ek joke sunao")
        )
    }

    private fun tryExecuteSmartRoutine(lower: String): JarvisActionOutput? {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        return when {
            lower.contains("good night") || lower.contains("sone ja raha") || lower.contains("sleep mode") -> {
                hardwareController.setDoNotDisturb(true)
                hardwareController.setBrightnessPercent(15)
                hardwareController.setFlashlight(false)
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_PAUSE)
                ok("Good night! Do Not Disturb on, screen dim aur music pause kar diya hai.", "Good Night Routine")
            }
            lower.contains("office mode") || lower.contains("work mode") || lower.contains("office pahunch gaya") -> {
                hardwareController.setRingerMode(AudioManager.RINGER_MODE_VIBRATE)
                hardwareController.setBrightnessPercent(65)
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_PAUSE)
                ok("Office Focus Mode active — phone vibrate par set aur music pause kar diya hai.", "Office Focus Mode")
            }
            lower.contains("good morning") || lower.contains("morning mode") || lower.contains("subah routine") -> {
                hardwareController.setDoNotDisturb(false)
                hardwareController.setRingerMode(AudioManager.RINGER_MODE_NORMAL)
                hardwareController.setBrightnessPercent(85)
                ok("Good morning! DND band, ring mode normal aur screen bright kar di hai.", "Good Morning Routine")
            }
            lower.contains("driving mode") || lower.contains("car mode") || lower.contains("earbuds mode") -> {
                hardwareController.setBrightnessPercent(90)
                val earbuds = hardwareController.isBluetoothAudioConnected()
                val note = if (earbuds) "Bluetooth earbuds linked hain." else "Bluetooth connect karke hands-free use karein."
                ok("Driving Hands-Free Mode active! $note Safe drive!", "Driving Mode")
            }
            else -> null
        }
    }

    private fun tryHandleProductivity(cleaned: String, lower: String): JarvisActionOutput? {
        // Clear Shopping List / Notes ("Shopping list clear karo" / "Saare notes delete karo")
        if (Regex("\\b(clear|empty|khaali|khali|delete\\s+all|saare\\s+delete|sab\\s+hatao)\\b").containsMatchIn(lower) &&
            Regex("\\b(shopping\\s*list|grocery|notes?|to-?do)\\b").containsMatchIn(lower)
        ) {
            val cat = when {
                lower.contains("shopping") || lower.contains("grocery") -> "shopping"
                lower.contains("to-do") || lower.contains("todo") -> "todo"
                else -> null
            }
            val removed = productivityStore.clearNotes(cat)
            val label = cat ?: "all"
            return ok("$label list se $removed items clear kar diye hain.", "Cleared ($removed)")
        }

        // Delete Latest Note / Shopping Item ("Last note delete karo" / "Aakhri item hatao")
        if (Regex("\\b(delete|remove|hatao)\\b").containsMatchIn(lower) &&
            Regex("\\b(last|latest|aakhri|pichla)\\b").containsMatchIn(lower) &&
            Regex("\\b(note|item|shopping|to-?do)\\b").containsMatchIn(lower)
        ) {
            val cat = if (lower.contains("shopping")) "shopping" else null
            val removed = productivityStore.deleteLatestNote(cat)
            return if (removed != null) {
                ok("Last item \"${removed.content}\" delete kar diya hai.", "Item Deleted")
            } else {
                ok("Delete karne ke liye koi saved item nahi mila.", "List Empty")
            }
        }

        // Search Saved Notes ("Notes me charger dhundo" / "Search notes for bill")
        val noteSearchHi = Regex("notes?\\s+me\\s+(.+?)\\s+(?:dhundo|search|find)\\b", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        val noteSearchEn = Regex("search\\s+notes?\\s+(?:for\\s+)?(.+)$", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        val noteQuery = noteSearchHi ?: noteSearchEn
        if (!noteQuery.isNullOrBlank()) {
            val found = productivityStore.searchNotes(noteQuery)
            return if (found.isEmpty()) {
                ok("Notes me \"$noteQuery\" se juda koi item nahi mila.", "No Match")
            } else {
                ok("\"$noteQuery\" ke liye ${found.size} note mile: ${found.take(3).joinToString(", ") { it.content }}.", "Found ${found.size}")
            }
        }

        // Read Shopping List / Notes
        if (Regex("\\b(read|sunao|batao|show|dikhao|kya\\s+hai)\\b").containsMatchIn(lower) &&
            Regex("\\b(shopping\\s*list|grocery|notes?|to-?do)\\b").containsMatchIn(lower)
        ) {
            val cat = if (lower.contains("shopping") || lower.contains("grocery")) "shopping" else null
            val items = productivityStore.loadNotes(cat)
            return if (items.isEmpty()) {
                ok("Abhi koi saved item nahi hai.", "List Empty")
            } else {
                val joined = items.take(5).joinToString(", ") { it.content }
                ok("Aapki list me ${items.size} items hain: $joined.", "${items.size} Saved Items")
            }
        }

        // Add to Shopping List
        val shopHi = Regex("shopping\\s*list\\s+me\\s+(.+?)\\s+(?:add|jod|likh|daal)\\b", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        val shopEn = Regex("\\badd\\s+(.+?)\\s+to\\s+(?:my\\s+)?shopping\\s*list\\b", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        val shopItem = shopHi ?: shopEn
        if (!shopItem.isNullOrBlank()) {
            productivityStore.addNote(shopItem, "shopping")
            return ok("\"$shopItem\" ko aapki shopping list me add kar diya hai.", "Shopping List")
        }

        // Take a Quick Note / To-Do
        val noteContent = Regex(
            "^(?:take\\s+a\\s+note|note\\s+likho|note\\s+karo|note\\s+save\\s+karo|add\\s+(?:a\\s+)?note|add\\s+to-?do)\\s*[:,-]?\\s*(.+)$",
            RegexOption.IGNORE_CASE
        ).find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        if (!noteContent.isNullOrBlank()) {
            val cat = if (lower.contains("to-do") || lower.contains("todo")) "todo" else "note"
            productivityStore.addNote(noteContent, cat)
            return ok("Note save kar liya hai: \"$noteContent\".", "Note Saved")
        }

        // Add Calendar Event
        if (Regex("\\b(calendar|meeting|appointment|event)\\b").containsMatchIn(lower) &&
            Regex("\\b(add|create|set|book|schedule|likho)\\b").containsMatchIn(lower)
        ) {
            val isTomorrow = lower.contains("kal") || lower.contains("tomorrow")
            val hour = Regex("\\b(\\d{1,2})\\s*(?:am|pm|baje)\\b", RegexOption.IGNORE_CASE)
                .find(lower)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 15
            val title = cleaned
                .replace(Regex("\\b(add|create|set|book|schedule|calendar|event|kal|tomorrow|today|aaj|ko|ka|ki|ke|at|on|for|karo|likho|me)\\b", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\b\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|baje)\\b", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
                .ifBlank { "Jarvis Meeting" }
            val opened = productivityStore.openCalendarInsert(title, isTomorrow, if (hour < 8) hour + 12 else hour)
            return if (opened) {
                ok("Calendar me \"$title\" schedule karne ke liye screen khol di hai.", "Calendar Event")
            } else {
                fail("Calendar app open nahi ho paya.", "Calendar Error")
            }
        }

        return null
    }

    private fun tryHandleNavigation(cleaned: String): JarvisActionOutput? {
        val patterns = listOf(
            Regex("(?:navigate\\s+to|directions\\s+to|route\\s+to|take\\s+me\\s+to)\\s+(.+)$", RegexOption.IGNORE_CASE),
            Regex("^(.+?)\\s+(?:ka\\s+rasta|ki\\s+direction|jaane\\s+ka\\s+rasta|navigate\\s+karo|le\\s+chalo)\\b", RegexOption.IGNORE_CASE),
            Regex("(?:rasta\\s+dikhao|route\\s+dikhao)\\s+(.+)$", RegexOption.IGNORE_CASE)
        )
        for (p in patterns) {
            val dest = p.find(cleaned)?.groupValues?.getOrNull(1)
                ?.replace(Regex("\\b(dikhao|batao|karo|please|on\\s+google\\s+maps)\\b", RegexOption.IGNORE_CASE), "")
                ?.trim()
            if (!dest.isNullOrBlank() && dest.length >= 2) {
                val launched = productivityStore.launchGoogleMapsNavigation(dest)
                return if (launched) {
                    ok("Google Maps par \"$dest\" ka turn-by-turn rasta khol raha hoon.", "Maps · $dest")
                } else {
                    fail("Google Maps launch nahi ho paya.", "Maps Error")
                }
            }
        }
        return null
    }

    private fun executeCustomRule(rule: CustomTriggerRule): JarvisActionOutput {
        val primary = rule.payloadPrimary.trim()
        val secondary = rule.payloadSecondary.trim()
        return when (rule.actionKind) {
            "speak_reply" -> ok(primary.ifBlank { "${rule.name} executed." }, "Custom: ${rule.name}")
            "run_command" -> execute(primary, allowCustomRules = false)
            "call_contact" -> handleCall("call $primary", "call ${primary.lowercase(Locale.ROOT)}")
            "send_whatsapp" -> handleWhatsApp("whatsapp $primary ${secondary.ifBlank { "Hello" }}")
            "send_sms" -> handleSms("sms $primary ${secondary.ifBlank { "Hello" }}")
            "set_alarm" -> handleSetAlarm("alarm $primary")
            "open_app" -> handleOpenApp("open ${primary.lowercase(Locale.ROOT)}")
            "media_control" -> handleMediaControl(primary, primary.lowercase(Locale.ROOT).ifBlank { "play" })
            else -> ok(primary.ifBlank { "${rule.name} triggered." }, "Custom: ${rule.name}")
        }
    }

    private fun isVideoRecordIntent(lower: String): Boolean {
        val hasVideo = lower.contains("video") || lower.contains("recording")
        if (!hasVideo) return false
        return lower.contains("record") || lower.contains("banao") || lower.contains("shoot") ||
            lower.contains("start") || lower.contains("chalu") || lower.contains("on") ||
            lower.contains("capture") || lower.contains("camera") || lower.contains("karo")
    }

    private fun isVideoStopIntent(lower: String): Boolean {
        return (lower.contains("video") || lower.contains("recording")) &&
            (lower.contains("stop") || lower.contains("band") || lower.contains("roko") || lower.contains("save"))
    }

    private fun handleVideoRecord(lower: String): JarvisActionOutput {
        val useFront = lower.contains("front") || lower.contains("selfie") || lower.contains("aage")
        val hasCamera = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        val hasMic = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

        if (hasCamera && hasMic) {
            val launched = runCatching {
                JarvisVideoRecorderActivity.launch(context, useFrontCamera = useFront)
                true
            }.getOrDefault(false)
            if (launched) {
                val lensLabel = if (useFront) "Front camera" else "Back camera"
                return ok(
                    "$lensLabel se video recording start kar di hai. Rokne ke liye Stop dabayein ya 'Video stop karo' bolein.",
                    "REC · $lensLabel"
                )
            }
        }

        val videoCameraIntent = Intent(MediaStore.INTENT_ACTION_VIDEO_CAMERA).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val captureIntent = Intent(MediaStore.ACTION_VIDEO_CAPTURE).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(videoCameraIntent)
            ok("Video camera open kar diya hai. Auto-start recording ke liye Camera permission allow karein.", "Video Camera")
        }.getOrElse {
            runCatching {
                context.startActivity(captureIntent)
                ok("Video recorder open kar diya hai.", "Video Camera")
            }.getOrElse {
                handleOpenCamera()
            }
        }
    }

    private fun isAudioRecordIntent(lower: String): Boolean {
        val hasAudio = lower.contains("audio") || lower.contains("voice memo") || lower.contains("voice note") || lower.contains("sound record")
        if (!hasAudio) return false
        return lower.contains("record") || lower.contains("banao") || lower.contains("start") || lower.contains("chalu") || lower.contains("karo")
    }

    private fun handleAudioRecord(): JarvisActionOutput {
        val recordIntent = Intent(MediaStore.Audio.Media.RECORD_SOUND_ACTION).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(recordIntent)
            ok("Voice recorder khol diya hai — apna audio memo record karein.", "Audio Recorder")
        }.getOrElse {
            handleOpenApp("open recorder")
        }
    }

    private fun isSelfieOrPhotoIntent(lower: String): Boolean {
        if (isVideoRecordIntent(lower) || isVideoStopIntent(lower)) return false
        return Regex("\\b(selfie|photo\\s+khicho|photo\\s+lo|take\\s+a?\\s*photo|click\\s+a?\\s*photo|take\\s+a?\\s*selfie|picture\\s+lo)\\b")
            .containsMatchIn(lower)
    }

    private fun handleSelfieOrPhoto(lower: String): JarvisActionOutput {
        val isSelfie = lower.contains("selfie") || lower.contains("front") || lower.contains("aage")
        val intent = Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (isSelfie) {
                putExtra("android.intent.extras.CAMERA_FACING", 1)
                putExtra("android.intent.extras.LENS_FACING_FRONT", 1)
                putExtra("android.intent.extra.USE_FRONT_CAMERA", true)
            }
        }
        return runCatching {
            context.startActivity(intent)
            if (isSelfie) {
                ok("Front selfie camera khol diya hai — smile Boss!", "Selfie Camera")
            } else {
                ok("Photo camera khol diya hai.", "Photo Camera")
            }
        }.getOrElse {
            handleOpenCamera()
        }
    }

    private fun tryHandleNearbyPlaces(cleaned: String, lower: String): JarvisActionOutput? {
        val patterns = listOf(
            Regex("(?:paas\\s+me|mere\\s+paas|nazdeek|najdeek|near\\s+me|nearby|nearest)\\s+(.+?)(?:\\s+(?:dikhao|batao|kahan\\s+hai|dhundo|find|search|show))?$", RegexOption.IGNORE_CASE),
            Regex("^(?:find|search|show)?\\s*(.+?)\\s+(?:near\\s+me|nearby|paas\\s+me)(?:\\s+(?:dikhao|batao))?$", RegexOption.IGNORE_CASE)
        )
        for (p in patterns) {
            val place = p.find(cleaned)?.groupValues?.getOrNull(1)
                ?.replace(Regex("\\b(dikhao|batao|dhundo|find|show|please|kahan\\s+hai)\\b", RegexOption.IGNORE_CASE), "")
                ?.trim()
            if (!place.isNullOrBlank() && place.length >= 2) {
                val okLaunch = productivityStore.launchNearbyPlacesSearch(place)
                return if (okLaunch) {
                    ok("Google Maps par aapke paas \"$place\" dikha raha hoon.", "Nearby: $place")
                } else {
                    fail("Google Maps open nahi ho paya.", "Maps Error")
                }
            }
        }
        return null
    }

    private fun tryHandleEmergencySos(lower: String): JarvisActionOutput? {
        if (!Regex("\\b(emergency|sos|police\\s+number|ambulance\\s+number|fire\\s+brigade|help\\s+me\\s+sos)\\b").containsMatchIn(lower)) {
            return null
        }
        val dialUri = when {
            lower.contains("ambulance") -> "tel:108"
            lower.contains("police") -> "tel:100"
            lower.contains("fire") -> "tel:101"
            else -> "tel:112"
        }
        // Always open dialer (ACTION_DIAL) for safety — never blind auto-call emergency numbers
        runCatching {
            context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse(dialUri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        return JarvisActionOutput(
            spokenText = profileManager.formatReply(
                "Emergency dialer khol diya hai. India emergency numbers: 112 National Emergency, 100 Police, 108 Ambulance, 101 Fire. Agar family ko message bhejna ho to 'WhatsApp Mom I need help' bolein."
            ),
            statusBadge = "Emergency SOS",
            success = true,
            quickReplies = listOf("WhatsApp Mom I need urgent help", "Call Papa", "Torch on karo")
        )
    }

    private fun tryHandleClipboardOrShare(cleaned: String, lower: String): JarvisActionOutput? {
        val copyMatch = Regex("^(?:copy\\s+karo|copy\\s+this|copy\\s+text|clipboard\\s+me\\s+copy\\s+karo)\\s*[:,-]?\\s*(.+)$", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        if (!copyMatch.isNullOrBlank()) {
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("Jarvis Copy", copyMatch))
            return ok("\"$copyMatch\" clipboard me copy kar diya hai.", "Copied")
        }

        val shareMatch = Regex("^(?:share\\s+karo|share\\s+this|share\\s+text)\\s*[:,-]?\\s*(.+)$", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        if (!shareMatch.isNullOrBlank()) {
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, shareMatch)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            val chooser = Intent.createChooser(sendIntent, "Share via Jarvis").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { context.startActivity(chooser) }
            return ok("\"$shareMatch\" share karne ke liye options khol diye hain.", "Share Sheet")
        }
        return null
    }

    private fun tryHandleWebOrAppSearch(cleaned: String, lower: String): JarvisActionOutput? {
        // 1. Amazon Search ("Amazon par power bank dhundo" / "Search shoes on Amazon")
        val amazonQ = Regex("(?:amazon\\s+(?:par|pe|me)\\s+(.+?)\\s+(?:search|dhundo|dikhao|find|kharido)|search\\s+(.+?)\\s+on\\s+amazon)", RegexOption.IGNORE_CASE)
            .find(cleaned)?.let { it.groupValues[1].ifBlank { it.groupValues[2] } }?.trim()
        if (!amazonQ.isNullOrBlank()) {
            val url = "https://www.amazon.in/s?k=${URLEncoder.encode(amazonQ, "UTF-8")}"
            openUrlSafe(url)
            return ok("Amazon par \"$amazonQ\" search kar raha hoon.", "Amazon Search")
        }

        // 2. Flipkart Search ("Flipkart par shoes search karo" / "Search mobile on Flipkart")
        val flipkartQ = Regex("(?:flipkart\\s+(?:par|pe|me)\\s+(.+?)\\s+(?:search|dhundo|dikhao|find|kharido)|search\\s+(.+?)\\s+on\\s+flipkart)", RegexOption.IGNORE_CASE)
            .find(cleaned)?.let { it.groupValues[1].ifBlank { it.groupValues[2] } }?.trim()
        if (!flipkartQ.isNullOrBlank()) {
            val url = "https://www.flipkart.com/search?q=${URLEncoder.encode(flipkartQ, "UTF-8")}"
            openUrlSafe(url)
            return ok("Flipkart par \"$flipkartQ\" search kar raha hoon.", "Flipkart Search")
        }

        // 3. Play Store App Search ("Play Store par Telegram search karo" / "Download Spotify")
        val playQ = Regex("(?:play\\s*store\\s+(?:par|pe|me)\\s+(.+?)\\s+(?:search|dhundo|dikhao|find|install|download)|(?:install|download)\\s+(.+?)\\s+(?:app|from\\s+play\\s*store))", RegexOption.IGNORE_CASE)
            .find(cleaned)?.let { it.groupValues[1].ifBlank { it.groupValues[2] } }?.trim()
        if (!playQ.isNullOrBlank()) {
            val marketUri = Uri.parse("market://search?q=${Uri.encode(playQ)}&c=apps")
            val opened = runCatching {
                context.startActivity(Intent(Intent.ACTION_VIEW, marketUri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            }.getOrDefault(false)
            if (!opened) {
                openUrlSafe("https://play.google.com/store/search?q=${URLEncoder.encode(playQ, "UTF-8")}&c=apps")
            }
            return ok("Play Store par \"$playQ\" khol raha hoon.", "Play Store")
        }

        // 4. YouTube Explicit Search ("YouTube par Python tutorial search karo" / "Search funny cats on YouTube")
        val ytSearchQ = Regex("(?:(?:youtube|yt)\\s+(?:par|pe|me)\\s+(.+?)\\s+(?:search|dhundo|dikhao|find)|search\\s+(.+?)\\s+on\\s+(?:youtube|yt))", RegexOption.IGNORE_CASE)
            .find(cleaned)?.let { it.groupValues[1].ifBlank { it.groupValues[2] } }?.trim()
        if (!ytSearchQ.isNullOrBlank()) {
            val url = "https://www.youtube.com/results?search_query=${URLEncoder.encode(ytSearchQ, "UTF-8")}"
            openUrlSafe(url, preferredPkg = "com.google.android.youtube")
            return ok("YouTube par \"$ytSearchQ\" search kar raha hoon.", "YouTube Search")
        }

        // 5. Google Explicit Browser Search ("Google par biryani recipe search karo" / "Google search ...")
        val googleQ = Regex("(?:google\\s+(?:par|pe|me)\\s+(.+?)\\s+(?:search|dhundo|dikhao|kholo|find)|(?:google\\s+search|search\\s+google\\s+for|search\\s+on\\s+google)\\s+(.+))", RegexOption.IGNORE_CASE)
            .find(cleaned)?.let { it.groupValues[1].ifBlank { it.groupValues[2] } }?.trim()
        if (!googleQ.isNullOrBlank()) {
            val url = "https://www.google.com/search?q=${URLEncoder.encode(googleQ, "UTF-8")}"
            openUrlSafe(url)
            return ok("Google par \"$googleQ\" khol raha hoon.", "Google Search")
        }

        return null
    }

    private fun openUrlSafe(url: String, preferredPkg: String? = null) {
        val uri = Uri.parse(url)
        if (preferredPkg != null) {
            val pkgLaunched = runCatching {
                context.startActivity(
                    Intent(Intent.ACTION_VIEW, uri).apply {
                        setPackage(preferredPkg)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                )
                true
            }.getOrDefault(false)
            if (pkgLaunched) return
        }
        runCatching {
            context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun tryHandleContactNumberLookup(cleaned: String, lower: String): JarvisActionOutput? {
        if (!Regex("\\b(number|phone\\s+number|contact\\s+number)\\b").containsMatchIn(lower)) return null
        if (lower.contains("random") || lower.contains("lucky") || lower.contains("last number")) return null
        val nameHi = Regex("^(.+?)\\s+ka\\s+(?:phone\\s+|mobile\\s+|contact\\s+)?number", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        val nameEn = Regex("(?:phone\\s+number\\s+(?:of|for)\\s+|what\\s+is\\s+)(.+?)(?:'s\\s+(?:phone\\s+)?number)?$", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        val target = (nameHi ?: nameEn)
            ?.replace(Regex("\\b(batao|show|tell\\s+me|kya\\s+hai|please)\\b", RegexOption.IGNORE_CASE), "")
            ?.trim()
        if (target.isNullOrBlank()) return null

        val contact = findContactByName(target)
            ?: return fail("$target ka number contacts me nahi mila.", "Contact Not Found")
        return ok("${contact.first} ka phone number hai ${contact.second}.", contact.first)
    }

    private fun tryHandleRedialOrCallback(lower: String): JarvisActionOutput? {
        val wantsMissed = Regex("\\b(missed\\s+call\\s+(?:par|pe|ko)?\\s*(?:wapas|back|call)|call\\s+back\\s+missed)\\b").containsMatchIn(lower)
        val wantsRedial = Regex("\\b(redial|last\\s+call|last\\s+number\\s+(?:par|pe|ko)?\\s*call|dobara\\s+call\\s+lagao|call\\s+back)\\b").containsMatchIn(lower)
        if (!wantsMissed && !wantsRedial) return null

        val hasLog = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED
        if (!hasLog) {
            return fail("Redial ke liye Setup tab me Call Log permission allow karein.", "Need Call Log")
        }

        val typeFilter = if (wantsMissed) "${CallLog.Calls.TYPE} = ${CallLog.Calls.MISSED_TYPE}" else null
        var lastNumber: String? = null
        var lastName: String? = null
        runCatching {
            context.contentResolver.query(
                CallLog.Calls.CONTENT_URI,
                arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME),
                typeFilter,
                null,
                "${CallLog.Calls.DATE} DESC"
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    lastNumber = cursor.getString(0)?.trim()
                    lastName = cursor.getString(1)?.trim()
                }
            }
        }
        val num = lastNumber
        if (num.isNullOrBlank()) {
            return fail(if (wantsMissed) "Koi recent missed call nahi mila." else "Call log me koi pichla number nahi mila.", "No Recent Call")
        }
        val label = lastName?.ifBlank { num } ?: num
        val cfg = profileManager.load()
        return placeCallOnSim(label, num, simSlotIndex = 0, simLabel = cfg.sim1Name, useSpeakerphone = lower.contains("speaker"))
    }

    private fun tryHandleEmailCompose(cleaned: String, lower: String): JarvisActionOutput? {
        val wantsCompose = Regex("\\b(email\\s+bhejo|send\\s+(?:an?\\s+)?email|mail\\s+bhejo|gmail\\s+compose|compose\\s+(?:an?\\s+)?email)\\b")
            .containsMatchIn(lower)
        if (!wantsCompose) return null

        val recipientRaw = Regex("(?:email\\s+bhejo|mail\\s+bhejo|send\\s+(?:an?\\s+)?email\\s+to)\\s+(\\S+)", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim()
        val subject = Regex("subject\\s+(.+?)(?:\\s+body\\b|$)", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim().orEmpty()
        val body = Regex("body\\s+(.+)$", RegexOption.IGNORE_CASE)
            .find(cleaned)?.groupValues?.getOrNull(1)?.trim().orEmpty()

        val emailAddress = if (!recipientRaw.isNullOrBlank()) {
            if (recipientRaw.contains("@")) recipientRaw else findEmailByContactName(recipientRaw)
        } else {
            null
        }

        val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:${emailAddress.orEmpty()}")).apply {
            if (subject.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, subject)
            if (body.isNotBlank()) putExtra(Intent.EXTRA_TEXT, body)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            val toLabel = emailAddress ?: recipientRaw ?: "Gmail"
            ok("$toLabel ke liye email compose screen khol di hai.", "Email Compose")
        }.getOrElse {
            fail("Email app open nahi ho paya.", "Email Error")
        }
    }

    private fun findEmailByContactName(query: String): String? {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            return null
        }
        val target = query.trim().lowercase(Locale.ROOT)
        var found: String? = null
        runCatching {
            context.contentResolver.query(
                ContactsContract.CommonDataKinds.Email.CONTENT_URI,
                arrayOf(ContactsContract.CommonDataKinds.Email.DISPLAY_NAME, ContactsContract.CommonDataKinds.Email.ADDRESS),
                null,
                null,
                null
            )?.use { cursor ->
                while (cursor.moveToNext()) {
                    val name = cursor.getString(0)?.lowercase(Locale.ROOT).orEmpty()
                    val addr = cursor.getString(1)?.trim().orEmpty()
                    if (addr.isNotBlank() && (name == target || name.contains(target))) {
                        found = addr
                        break
                    }
                }
            }
        }
        return found
    }

    private fun tryHandleShowClockPanels(lower: String): JarvisActionOutput? {
        if (Regex("\\b(show\\s+alarms?|alarms?\\s+dikhao|all\\s+alarms?|mera\\s+alarm)\\b").containsMatchIn(lower)) {
            runCatching {
                context.startActivity(Intent(AlarmClock.ACTION_SHOW_ALARMS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            return ok("Aapke saare alarms khol diye hain.", "All Alarms")
        }
        if (Regex("\\b(show\\s+timers?|timers?\\s+dikhao|stopwatch)\\b").containsMatchIn(lower)) {
            val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) AlarmClock.ACTION_SHOW_TIMERS else AlarmClock.ACTION_SHOW_ALARMS
            runCatching {
                context.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            return ok("Clock timers aur stopwatch khol diya hai.", "Clock Timers")
        }
        return null
    }

    private fun isCameraLaunchIntent(lower: String): Boolean {
        return lower.contains("camera") &&
            (lower.contains("open") || lower.contains("khol") || lower.contains("start") ||
                lower.contains("chalu") || lower.contains("karo") || lower.contains("launch") ||
                lower.contains("selfie") || lower.contains("photo"))
    }

    private fun handleOpenCamera(): JarvisActionOutput {
        val intent = Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            ok("Camera open kar raha hoon.", "Camera Opened")
        }.getOrElse {
            handleOpenApp("open camera")
        }
    }

    private fun isExplicitReadNotificationIntent(lower: String): Boolean {
        val hasNotif = lower.contains("notification") || lower.contains("notif")
        if (!hasNotif) return false
        return lower.contains("read") || lower.contains("padh") || lower.contains("sunao") ||
            lower.contains("batao") || lower.contains("kya aaya") || lower.contains("suna")
    }

    private fun isNotificationSourceQuery(lower: String): Boolean {
        val hasNotif = lower.contains("notification") || lower.contains("notif")
        if (!hasNotif) return false
        return lower.contains("kiska") || lower.contains("kisne") || lower.contains("kis app") ||
            lower.contains("source") || lower.contains("which app") || lower.contains("kahan se") ||
            lower.contains("kaha se")
    }

    private fun isPendingNotificationCheck(lower: String): Boolean {
        val hasNotif = lower.contains("notification") || lower.contains("notif") || lower.contains("alert")
        if (!hasNotif || isNotificationSourceQuery(lower) || isExplicitReadNotificationIntent(lower)) return false
        return lower.contains("pending") || lower.contains("koi") || lower.contains("any") ||
            lower.contains("hai") || lower.contains("hain") || lower.contains("check")
    }

    private fun handlePendingNotificationCheck(): JarvisActionOutput {
        val unread = AssistantNotificationListenerService.getUnreadMessages()
        if (unread.isEmpty()) {
            return ok("Nahi, abhi koi pending notification nahi hai.", "0 Pending")
        }
        val msg = if (unread.size == 1) {
            "Haan, 1 pending notification hai."
        } else {
            "Haan, ${unread.size} pending notifications hain."
        }
        return JarvisActionOutput(
            spokenText = profileManager.formatReply(msg),
            statusBadge = "${unread.size} Pending",
            success = true,
            quickReplies = listOf("Kiska notification hai?", "Unread notifications padho")
        )
    }

    private fun handleNotificationSourcesOnly(): JarvisActionOutput {
        val unread = AssistantNotificationListenerService.getUnreadMessages()
        if (unread.isEmpty()) {
            return ok("Abhi koi pending notification nahi hai.", "No Sources")
        }
        val sources = unread.map { it.appLabel }.distinct()
        val formatted = if (sources.size == 1) {
            sources.first()
        } else {
            "${sources.dropLast(1).joinToString(", ")} aur ${sources.last()}"
        }
        return ok("$formatted se notification aaya hai.", "Sources: ${sources.joinToString(", ")}")
    }

    private fun handleMorningBriefing(): JarvisActionOutput {
        val timeStr = SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date())
        val battery = readBatteryPercent()
        val unread = AssistantNotificationListenerService.getUnreadMessages()
        val mailCount = unread.count { it.appLabel.equals("Gmail", ignoreCase = true) }
        val waCount = unread.count { it.appLabel.contains("WhatsApp", ignoreCase = true) }
        val smsCount = unread.count { it.appLabel.equals("SMS", ignoreCase = true) }
        val missedCalls = readRecentMissedCallCount()
        val reminders = getSavedReminders()

        val sb = StringBuilder()
        sb.append("Good morning. Abhi $timeStr hue hain aur battery $battery percent hai. ")
        if (unread.isEmpty()) {
            sb.append("Abhi koi unread mail ya message nahi hai. ")
        } else {
            sb.append("Aapke $mailCount unread emails, $waCount WhatsApp messages aur $smsCount SMS hain. ")
            val top = unread.first()
            sb.append("Sabse naya message ${top.sender} ka ${top.appLabel} par aaya hai: ${top.body}. ")
        }
        if (missedCalls > 0) {
            sb.append("$missedCalls recent missed calls hain. ")
        }
        if (reminders.isNotEmpty()) {
            sb.append("Aapke ${reminders.size} reminders saved hain, pehla hai: ${reminders.first()}.")
        }
        return ok(sb.toString().trim(), "Morning Briefing")
    }

    private fun isReadInboxIntent(lower: String): Boolean {
        val hasTarget = lower.contains("mail") ||
            lower.contains("email") ||
            lower.contains("gmail") ||
            lower.contains("message") ||
            lower.contains("msg") ||
            lower.contains("whatsapp") ||
            lower.contains("sms") ||
            lower.contains("notification")
        val hasReadVerb = lower.contains("read") ||
            lower.contains("padh") ||
            lower.contains("sunao") ||
            lower.contains("batao") ||
            lower.contains("check") ||
            lower.contains("unread") ||
            lower.contains("kiska") ||
            lower.contains("aaya")
        return hasTarget && hasReadVerb
    }

    private fun handleReadInbox(lower: String): JarvisActionOutput {
        val all = AssistantNotificationListenerService.getUnreadMessages()
        val filtered = when {
            lower.contains("mail") || lower.contains("gmail") ->
                all.filter { it.appLabel.equals("Gmail", ignoreCase = true) }
            lower.contains("whatsapp") ->
                all.filter { it.appLabel.contains("WhatsApp", ignoreCase = true) }
            lower.contains("sms") ->
                all.filter { it.appLabel.equals("SMS", ignoreCase = true) }
            else -> all
        }

        if (filtered.isEmpty()) {
            return ok(
                "Abhi koi unread message ya email nahi mila. Confirm karein ki Permissions tab me Notification Access ON hai.",
                "Inbox Empty"
            )
        }

        val spokenList = filtered.take(4).joinToString(". ") { msg ->
            "${msg.appLabel} par ${msg.sender} ne bheja hai: ${msg.body}"
        }
        return ok(
            "Aapke ${filtered.size} unread messages hain. $spokenList.",
            "Read ${filtered.size} Unread"
        )
    }

    private fun handleNotificationReply(cleaned: String, lower: String): JarvisActionOutput {
        val unread = AssistantNotificationListenerService.getUnreadMessages()
        if (unread.isEmpty()) {
            return fail("Reply bhejne ke liye koi active unread notification nahi mila.", "No Active Thread")
        }

        // Extract reply body after keywords like "reply karo", "saying", "that", "ki"
        val replyBody = Regex(
            "(?:reply\\s+(?:karo|bhejo|do|to\\s+\\S+)?|jawab\\s+(?:do|bhejo)|saying|bol\\s+do|likh\\s+do)\\s*(?:ki|that|:)?\\s*(.+)",
            RegexOption.IGNORE_CASE
        ).find(cleaned)?.groupValues?.getOrNull(1)?.trim().orEmpty()

        if (replyBody.isBlank()) {
            return fail("Reply me kya likhna hai wo bhi boliye, jaise: Priya ko reply karo main 5 minute me aa raha hoon.", "Need Reply Text")
        }

        val target = unread.firstOrNull { msg ->
            lower.contains(msg.sender.lowercase(Locale.ROOT).split(" ").first())
        } ?: unread.first()

        val sent = AssistantNotificationListenerService.replyToMessage(context, target.key, replyBody)
        return if (sent) {
            ok("${target.sender} ko ${target.appLabel} par reply bhej diya: $replyBody", "Reply Sent")
        } else {
            fail("${target.sender} ke notification me direct inline reply support nahi tha.", "Reply Unavailable")
        }
    }

    private fun detectSimSlot(lower: String): Pair<Int, String>? {
        val cfg = profileManager.load()
        val s1 = cfg.sim1Name.lowercase(Locale.ROOT)
        val s2 = cfg.sim2Name.lowercase(Locale.ROOT)
        if ((s1.isNotBlank() && lower.contains(s1)) ||
            Regex("\\b(sim\\s*1|sim\\s*one|first\\s*sim|pehla|pehle|personal|private|home)\\b").containsMatchIn(lower)
        ) {
            return 0 to cfg.sim1Name
        }
        if ((s2.isNotBlank() && lower.contains(s2)) ||
            Regex("\\b(sim\\s*2|sim\\s*two|second\\s*sim|dusra|doosra|office|work|business)\\b").containsMatchIn(lower)
        ) {
            return 1 to cfg.sim2Name
        }
        return null
    }

    private fun resolveSimReply(prompt: PendingPrompt.AwaitingSim, lowerReply: String): JarvisActionOutput {
        val choice = detectSimSlot(lowerReply)
        if (choice == null) {
            val cfg = profileManager.load()
            return JarvisActionOutput(
                spokenText = "Samajh nahi aaya — ${cfg.sim1Name} SIM ya ${cfg.sim2Name} SIM?",
                statusBadge = "Choose SIM",
                success = true,
                autoListenFollowUp = true,
                quickReplies = listOf(cfg.sim1Name, cfg.sim2Name, "Cancel")
            )
        }
        pendingPrompt = null
        return placeCallOnSim(
            displayName = prompt.displayName,
            numberToDial = prompt.phoneNumber,
            simSlotIndex = choice.first,
            simLabel = choice.second,
            useSpeakerphone = prompt.useSpeakerphone
        )
    }

    private fun isCallIntent(lower: String): Boolean {
        return Regex("\\b(call|dial|ring)\\b").containsMatchIn(lower) ||
            lower.contains("phone lagao") ||
            lower.contains("phone karo") ||
            lower.contains("phone milao") ||
            lower.contains("call lagao") ||
            lower.contains("call karo") ||
            lower.contains("कॉल") ||
            lower.contains("फोन करो") ||
            lower.contains("फोन लगाओ") ||
            lower.contains("फोन मिलाओ")
    }

    private fun handleCall(cleaned: String, lower: String): JarvisActionOutput {
        val inlineSim = detectSimSlot(lower)
        val wantsSpeaker = lower.contains("speaker") || lower.contains("loudspeaker") || lower.contains("स्पीकर")
        val normalizedLatin = transliterateDevanagariBasic(cleaned)
        val rawTarget = normalizedLatin
            .replace(Regex("^(hey\\s+|ok\\s+)?(jarvis|friday)[,\\s]*", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\b(call|dial|ring|phone|lagao|laga\\s*do|karo|kar\\s*do|milao|ko|please|bhai|speaker|loudspeaker|par|pe)\\b", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("\\b(from|via|using|with|on|se|sim\\s*1|sim\\s*2|sim|personal|office|work|private)\\b", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

        if (rawTarget.isBlank()) {
            return fail("Kisko call lagana hai, naam ya number boliye.", "Need Contact")
        }

        val directDigits = rawTarget.filter { it.isDigit() || it == '+' }
        val numberToDial: String
        val displayName: String

        if (directDigits.length >= 6) {
            numberToDial = directDigits
            displayName = directDigits
        } else {
            val contact = findContactByName(rawTarget)
                ?: return fail(
                    "$rawTarget contacts me nahi mila. Confirm karein ki Contacts permission allow hai.",
                    "Contact Not Found"
                )
            displayName = contact.first
            numberToDial = contact.second
        }

        if (inlineSim != null) {
            return placeCallOnSim(displayName, numberToDial, inlineSim.first, inlineSim.second, wantsSpeaker)
        }

        val cfg = profileManager.load()
        // If phone has only 1 active SIM, place the call immediately instead of asking SIM 1 vs SIM 2
        val hasPhoneStatePerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_PHONE_STATE
        ) == PackageManager.PERMISSION_GRANTED
        if (hasPhoneStatePerm) {
            val simCount = runCatching {
                val telecom = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                telecom?.callCapablePhoneAccounts?.size ?: 0
            }.getOrDefault(0)
            if (simCount == 1) {
                return placeCallOnSim(displayName, numberToDial, 0, cfg.sim1Name, wantsSpeaker)
            }
        }

        pendingPrompt = PendingPrompt.AwaitingSim(displayName, numberToDial, wantsSpeaker)
        return JarvisActionOutput(
            spokenText = profileManager.formatReply(
                "$displayName ko kaunse SIM se call karu — ${cfg.sim1Name} ya ${cfg.sim2Name}?"
            ),
            statusBadge = "Choose SIM · $displayName",
            success = true,
            autoListenFollowUp = true,
            quickReplies = listOf(cfg.sim1Name, cfg.sim2Name, "Cancel")
        )
    }

    private fun placeCallOnSim(
        displayName: String,
        numberToDial: String,
        simSlotIndex: Int,
        simLabel: String,
        useSpeakerphone: Boolean = false
    ): JarvisActionOutput {
        val hasCallPerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CALL_PHONE
        ) == PackageManager.PERMISSION_GRANTED

        val intent = Intent(if (hasCallPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL).apply {
            data = Uri.parse("tel:${Uri.encode(numberToDial)}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra("com.android.phone.force.slot", true)
            putExtra("com.android.phone.extra.slot", simSlotIndex)
            putExtra("simSlot", simSlotIndex)
            if (useSpeakerphone) {
                putExtra(TelecomManager.EXTRA_START_CALL_WITH_SPEAKERPHONE, true)
            }
        }

        if (useSpeakerphone) {
            runCatching {
                val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                am?.isSpeakerphoneOn = true
            }
        }

        val hasPhoneStatePerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_PHONE_STATE
        ) == PackageManager.PERMISSION_GRANTED

        if (hasPhoneStatePerm) {
            runCatching {
                val telecom = context.getSystemService(Context.TELECOM_SERVICE) as? TelecomManager
                val accounts = telecom?.callCapablePhoneAccounts.orEmpty()
                val handle = accounts.getOrNull(simSlotIndex) ?: accounts.firstOrNull()
                if (handle != null) {
                    intent.putExtra(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, handle)
                }
            }
        }

        return runCatching {
            context.startActivity(intent)
            ok("$simLabel SIM se $displayName ko call laga raha hoon.", "Calling ($simLabel)")
        }.getOrElse {
            fail("Call launch karne me problem aayi: ${it.localizedMessage}", "Call Error")
        }
    }

    private fun handleWhatsApp(cleaned: String): JarvisActionOutput {
        val stripped = cleaned
            .replace(Regex("^(hey\\s+|ok\\s+)?(jarvis|friday)[,\\s]*", RegexOption.IGNORE_CASE), "")
            .replace(Regex("^(send\\s+)?whatsapp\\s+(to\\s+)?", RegexOption.IGNORE_CASE), "")
            .trim()

        val parts = stripped.split(Regex("\\s+"), limit = 2)
        val targetName = parts.getOrNull(0).orEmpty()
        val messageText = parts.getOrNull(1).orEmpty().ifBlank { "Hello" }
        if (targetName.isBlank()) {
            return fail("WhatsApp kisko bhejna hai? Jaise boliye: WhatsApp Rahul hello bhai.", "Need Recipient")
        }

        val contact = findContactByName(targetName)
        val rawPhone = contact?.second ?: targetName.filter { it.isDigit() }
        val digits = rawPhone.filter { it.isDigit() }
        if (digits.length < 10) {
            return fail("$targetName ka number contacts me nahi mila.", "Contact Not Found")
        }
        val e164 = if (digits.length == 10) "91$digits" else digits
        val encodedMsg = URLEncoder.encode(messageText, "UTF-8")
        val uri = Uri.parse("https://wa.me/$e164?text=$encodedMsg")
        val intent = Intent(Intent.ACTION_VIEW, uri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            WhatsAppAccessibilityService.armAutoSend()
            context.startActivity(intent)
            ok("${contact?.first ?: targetName} ka WhatsApp chat message ke saath khol diya.", "WhatsApp Opened")
        }.getOrElse {
            WhatsAppAccessibilityService.pendingExplicitSend = false
            fail("WhatsApp open nahi ho paya.", "WhatsApp Error")
        }
    }

    private fun handleSms(cleaned: String): JarvisActionOutput {
        val stripped = cleaned
            .replace(Regex("^(hey\\s+|ok\\s+)?(jarvis|friday)[,\\s]*", RegexOption.IGNORE_CASE), "")
            .replace(Regex("^(send\\s+)?sms\\s+(to\\s+)?", RegexOption.IGNORE_CASE), "")
            .trim()
        val parts = stripped.split(Regex("\\s+"), limit = 2)
        val targetName = parts.getOrNull(0).orEmpty()
        val body = parts.getOrNull(1).orEmpty()
        if (targetName.isBlank() || body.isBlank()) {
            return fail("SMS bhejne ke liye naam aur message dono boliye, jaise: SMS Rahul pahunch gaya.", "Need SMS Details")
        }

        val contact = findContactByName(targetName)
        val number = contact?.second ?: targetName.filter { it.isDigit() || it == '+' }
        if (number.length < 6) {
            return fail("$targetName ka phone number contacts me nahi mila.", "Contact Not Found")
        }

        val hasSmsPerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.SEND_SMS
        ) == PackageManager.PERMISSION_GRANTED

        if (hasSmsPerm) {
            return runCatching {
                val smsManager = (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    context.getSystemService(SmsManager::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getDefault()
                }) ?: throw IllegalStateException("SMS service unavailable on this device")
                smsManager.sendTextMessage(number, null, body, null, null)
                ok("${contact?.first ?: number} ko SMS bhej diya: $body", "SMS Sent")
            }.getOrElse {
                fail("SMS bhejne me error aaya: ${it.localizedMessage}", "SMS Error")
            }
        }

        val fallback = Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:${Uri.encode(number)}")).apply {
            putExtra("sms_body", body)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(fallback)
            ok("SMS app me ${contact?.first ?: number} ke liye message ready kar diya.", "SMS Composer")
        }.getOrElse {
            fail("SMS app open nahi ho paya.", "SMS Error")
        }
    }

    private fun handleSetAlarm(lower: String): JarvisActionOutput {
        val match = Regex("(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|baje|subah|shaam)?").find(lower)
        var hour = match?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 7
        val minute = match?.groupValues?.getOrNull(2)?.toIntOrNull() ?: 0
        val meridiem = match?.groupValues?.getOrNull(3).orEmpty()

        if ((meridiem == "pm" || meridiem == "shaam") && hour in 1..11) hour += 12
        if (meridiem == "am" && hour == 12) hour = 0
        hour = hour.coerceIn(0, 23)

        val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, hour)
            putExtra(AlarmClock.EXTRA_MINUTES, minute.coerceIn(0, 59))
            putExtra(AlarmClock.EXTRA_MESSAGE, "Jarvis Alarm")
            putExtra(AlarmClock.EXTRA_SKIP_UI, false)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            val formatted = String.format(Locale.US, "%02d:%02d", hour, minute)
            ok("$formatted ka alarm set kar diya hai.", "Alarm $formatted")
        }.getOrElse {
            fail("Alarm app open nahi ho paya.", "Alarm Error")
        }
    }

    private fun handleSetTimer(lower: String): JarvisActionOutput {
        val match = Regex("(\\d+)\\s*(second|sec|minute|min|hour|ghanta)?").find(lower)
        val value = match?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 5
        val unit = match?.groupValues?.getOrNull(2).orEmpty()
        val seconds = when {
            unit.startsWith("sec") -> value
            unit.startsWith("hour") || unit.startsWith("ghanta") -> value * 3600
            else -> value * 60
        }
        val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
            putExtra(AlarmClock.EXTRA_LENGTH, seconds.coerceAtLeast(5))
            putExtra(AlarmClock.EXTRA_MESSAGE, "Jarvis Timer")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            ok("$value ${if (unit.isBlank()) "minute" else unit} ka timer chalu kar diya.", "Timer Set")
        }.getOrElse {
            fail("Timer open nahi ho paya.", "Timer Error")
        }
    }

    private fun handleReminder(cleaned: String, lower: String): JarvisActionOutput {
        if (lower.contains("batao") || lower.contains("show") || lower.contains("list") || lower.contains("read")) {
            val list = getSavedReminders()
            return if (list.isEmpty()) {
                ok("Abhi koi reminder saved nahi hai.", "0 Reminders")
            } else {
                ok("Aapke reminders hain: ${list.joinToString(". ")}", "${list.size} Reminders")
            }
        }

        val note = cleaned
            .replace(Regex("^(hey\\s+|ok\\s+)?(jarvis|friday)[,\\s]*", RegexOption.IGNORE_CASE), "")
            .replace(Regex("^(remind me to|set a?\\s*reminder( to| for)?|yaad dilana( ki)?)\\s*", RegexOption.IGNORE_CASE), "")
            .trim()
        if (note.isBlank()) {
            return fail("Reminder me kya save karna hai wo boliye.", "Need Reminder")
        }
        val current = getSavedReminders().toMutableList()
        current.add(0, note)
        remindersPrefs.edit().putString("items", current.take(15).joinToString("||")).apply()
        return ok("Reminder save kar diya: $note", "Reminder Saved")
    }

    private fun isMediaIntent(lower: String): Boolean {
        if (lower.contains("play store") || lower.contains("playstore")) return false
        return lower.contains("play") ||
            lower.contains("pause") ||
            lower.contains("gana") ||
            lower.contains("gaana") ||
            lower.contains("gaane") ||
            lower.contains("music") ||
            lower.contains("song") ||
            lower.contains("bajao") ||
            lower.contains("next song") ||
            lower.contains("agla gaana") ||
            lower.contains("previous song") ||
            lower.contains("pichla gaana") ||
            lower.contains("volume") ||
            lower.contains("awaaz badhao") ||
            lower.contains("awaaz kam")
    }

    private fun isNetworkAvailable(): Boolean {
        return runCatching {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
                ?: return false
            val network = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        }.getOrDefault(false)
    }

    private fun detectHindiMoodQuery(lower: String): Pair<String, String>? {
        return when {
            Regex("\\b(romantic|love|pyar|pyaar|ishq|mohabbat|arijit)\\b").containsMatchIn(lower) ->
                "Romantic Hindi" to "best hindi romantic songs arijit singh"
            Regex("\\b(party|dance|dj|club|nach|bhangra|fast)\\b").containsMatchIn(lower) ->
                "Party Hindi" to "latest bollywood hindi party dance hits"
            Regex("\\b(lofi|lo-fi|chill|relax|study|focus|calm|peaceful|soft)\\b").containsMatchIn(lower) ->
                "Lo-Fi Hindi" to "hindi bollywood lofi chill songs"
            Regex("\\b(sad|emotional|dard|alone|heartbreak|dukhi)\\b").containsMatchIn(lower) ->
                "Sad Hindi" to "best hindi sad emotional songs"
            Regex("\\b(workout|gym|energy|energetic|motivational|running|josh)\\b").containsMatchIn(lower) ->
                "Workout Hindi" to "hindi motivational workout gym songs"
            Regex("\\b(devotional|bhajan|bhakti|aarti|hanuman|krishna|shiv)\\b").containsMatchIn(lower) ->
                "Devotional Bhajan" to "peaceful hindi morning bhajan songs"
            else -> null
        }
    }

    private fun resolveMusicMoodReply(
        prompt: PendingPrompt.AwaitingMusicMood,
        cleaned: String,
        lowerReply: String
    ): JarvisActionOutput {
        pendingPrompt = null
        val wantsOffline = lowerReply.contains("offline") || lowerReply.contains("local") ||
            (prompt.preferredSource == "offline" && !lowerReply.contains("youtube") && !lowerReply.contains("online"))
        val moodMatch = detectHindiMoodQuery(lowerReply)

        if (wantsOffline || (!isNetworkAvailable() && !lowerReply.contains("youtube"))) {
            val label = moodMatch?.first ?: cleaned
            return playOfflineSongOrFallback(query = null, moodHint = label)
        }

        val query = moodMatch?.second ?: "$cleaned hindi song"
        val label = moodMatch?.first ?: cleaned
        return launchYouTubeSearch(query, label)
    }

    fun extractOnlineSongAutoPlayQuery(rawUtterance: String): String? {
        val lower = rawUtterance.trim().lowercase(Locale.ROOT)
        if (lower.contains("offline") || lower.contains("local") || lower.contains("play store") || lower.contains("playstore")) return null
        if (!isMediaIntent(lower)) return null
        if (lower.contains("pause") || lower.contains("stop") || lower.contains("band") || lower.contains("next") || lower.contains("previous") || lower.contains("volume")) {
            return null
        }

        val ytDirectHi = Regex(
            "^(?:youtube|yt|online)?\\s*(?:par|pe|mein|me|se)?\\s*(.+?)\\s+(?:song|songs|gana|gaana|gaane)?\\s*(?:bajao|baja\\s*do|play\\s*karo|play\\s*kar\\s*do|chalao|chala\\s*do)$",
            RegexOption.IGNORE_CASE
        ).find(lower)?.groupValues?.getOrNull(1)?.trim()
        val ytDirectEn = Regex("^play\\s+(?:the\\s+)?(.+?)(?:\\s+(?:on\\s+)?(?:youtube|yt|online|song|music))?$", RegexOption.IGNORE_CASE)
            .find(lower)?.groupValues?.getOrNull(1)?.trim()
        val rawCandidate = (ytDirectHi ?: ytDirectEn)?.trim().orEmpty()
        val genericWords = setOf("", "music", "the music", "song", "songs", "a song", "gana", "gaana", "gaane", "koi", "koi gana", "koi gaana", "koi song")
        if (rawCandidate.isNotBlank() && rawCandidate !in genericWords) {
            return detectHindiMoodQuery(rawCandidate)?.second ?: rawCandidate
        }
        return detectHindiMoodQuery(lower)?.second
    }

    fun launchResolvedYouTubeOrSearch(label: String, directWatchUrl: String?): JarvisActionOutput {
        if (!directWatchUrl.isNullOrBlank()) {
            val uri = Uri.parse(directWatchUrl)
            val ytIntent = Intent(Intent.ACTION_VIEW, uri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                setPackage("com.google.android.youtube")
            }
            val started = runCatching {
                context.startActivity(ytIntent)
                true
            }.getOrElse {
                runCatching {
                    context.startActivity(Intent(Intent.ACTION_VIEW, uri).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) })
                    true
                }.getOrDefault(false)
            }
            if (started) {
                return ok("YouTube par $label directly play kar raha hoon.", "YouTube Auto-Play")
            }
        }
        return launchYouTubeSearch(label, label)
    }

    private fun launchYouTubeSearch(query: String, label: String): JarvisActionOutput {
        // First try Android's official auto-play intent (auto-starts song in YouTube Music / Spotify / YouTube!)
        val autoPlayIntent = Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra(MediaStore.EXTRA_MEDIA_FOCUS, "vnd.android.cursor.item/*")
            putExtra(SearchManager.QUERY, query.trim())
            putExtra(MediaStore.EXTRA_MEDIA_TITLE, query.trim())
        }
        val autoPlayed = runCatching {
            val ytMusicIntent = Intent(autoPlayIntent).setPackage("com.google.android.apps.youtube.music")
            context.startActivity(ytMusicIntent)
            true
        }.getOrElse {
            runCatching {
                val ytAutoIntent = Intent(autoPlayIntent).setPackage("com.google.android.youtube")
                context.startActivity(ytAutoIntent)
                true
            }.getOrDefault(false)
        }
        if (autoPlayed) {
            return ok("YouTube par $label directly play kar raha hoon.", "YouTube Auto-Play")
        }

        val encoded = URLEncoder.encode(query.trim(), "UTF-8")
        val ytUrl = Uri.parse("https://www.youtube.com/results?search_query=$encoded")
        val ytIntent = Intent(Intent.ACTION_VIEW, ytUrl).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            setPackage("com.google.android.youtube")
        }
        val launched = runCatching {
            context.startActivity(ytIntent)
            true
        }.getOrElse {
            runCatching {
                val browserIntent = Intent(Intent.ACTION_VIEW, ytUrl).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(browserIntent)
                true
            }.getOrDefault(false)
        }
        return if (launched) {
            ok("YouTube par $label Hindi songs chala raha hoon.", "YouTube · $label")
        } else {
            playOfflineSongOrFallback(query = query, moodHint = label)
        }
    }

    private fun playOfflineSongOrFallback(query: String?, moodHint: String?): JarvisActionOutput {
        val localTrack = LocalMusicPlayer.playMatching(context, query = query, moodHint = moodHint)
        if (localTrack != null) {
            return ok(
                "Offline phone library se \"${localTrack.title}\" play kar raha hoon.",
                "Offline MP3 · ${localTrack.title.take(18)}"
            )
        }
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_PLAY)
        val permHint = if (!LocalMusicPlayer.hasAudioPermission(context)) {
            " Offline MP3 ke liye Setup me Audio Storage permission allow karein."
        } else {
            ""
        }
        return ok("Offline music player se gaana play kar raha hoon.$permHint", "Offline Music")
    }

    private fun handleMediaControl(cleaned: String, lower: String): JarvisActionOutput {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        when {
            lower.contains("volume up") || lower.contains("volume badhao") || lower.contains("awaaz badhao") -> {
                audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                return ok("Media volume badha diya hai.", "Volume Up")
            }
            lower.contains("volume down") || lower.contains("volume kam") || lower.contains("awaaz kam") -> {
                audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                return ok("Media volume kam kar diya hai.", "Volume Down")
            }
            lower.contains("next") || lower.contains("agla") -> {
                val nextLocal = LocalMusicPlayer.playNext()
                if (nextLocal != null) {
                    return ok("Agla offline gaana \"${nextLocal.title}\" play kar raha hoon.", "Next MP3")
                }
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_NEXT)
                return ok("Agla track chala diya.", "Next Track")
            }
            lower.contains("previous") || lower.contains("pichla") -> {
                val prevLocal = LocalMusicPlayer.playPrevious()
                if (prevLocal != null) {
                    return ok("Pichla offline gaana \"${prevLocal.title}\" play kar raha hoon.", "Prev MP3")
                }
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_PREVIOUS)
                return ok("Pichla track chala diya.", "Previous Track")
            }
            lower.contains("pause") || lower.contains("band") || lower.contains("roko") -> {
                if (LocalMusicPlayer.pause()) {
                    return ok("Offline music pause kar diya.", "MP3 Paused")
                }
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_PAUSE)
                return ok("Music pause kar diya.", "Media Paused")
            }
        }

        val wantsOffline = lower.contains("offline") || lower.contains("local") || lower.contains("mp3")

        val ytDirectHi = Regex(
            "^(?:youtube|yt|online|offline)?\\s*(?:par|pe|mein|me|se)?\\s*(.+?)\\s+(?:song|songs|gana|gaana|gaane|mp3)?\\s*(?:bajao|baja\\s*do|play\\s*karo|play\\s*kar\\s*do|chalao|chala\\s*do)$",
            RegexOption.IGNORE_CASE
        ).find(lower)?.groupValues?.getOrNull(1)?.trim()
        val ytDirectEn = Regex("^play\\s+(?:the\\s+)?(.+?)(?:\\s+(?:on\\s+)?(?:youtube|yt|online|offline|song|music))?$", RegexOption.IGNORE_CASE)
            .find(lower)?.groupValues?.getOrNull(1)?.trim()
        val rawCandidate = (ytDirectHi ?: ytDirectEn)?.trim().orEmpty()
        val genericWords = setOf("", "music", "the music", "song", "songs", "a song", "gana", "gaana", "gaane", "koi", "koi gana", "koi gaana", "koi song", "offline", "local")
        val directQuery = if (rawCandidate.lowercase(Locale.ROOT) in genericWords) null else rawCandidate

        if (directQuery != null && directQuery.isNotBlank() && detectHindiMoodQuery(directQuery) == null) {
            return if (!wantsOffline && isNetworkAvailable()) {
                launchYouTubeSearch(directQuery, directQuery)
            } else {
                playOfflineSongOrFallback(query = directQuery, moodHint = null)
            }
        }

        val inlineMood = detectHindiMoodQuery(lower)
        if (inlineMood != null) {
            return if (wantsOffline || !isNetworkAvailable()) {
                playOfflineSongOrFallback(query = null, moodHint = inlineMood.first)
            } else {
                launchYouTubeSearch(inlineMood.second, inlineMood.first)
            }
        }

        if (wantsOffline) {
            return playOfflineSongOrFallback(query = null, moodHint = null)
        }

        val pref = when {
            lower.contains("youtube") || lower.contains("online") -> "youtube_online"
            else -> "auto"
        }
        pendingPrompt = PendingPrompt.AwaitingMusicMood(pref)
        return JarvisActionOutput(
            spokenText = profileManager.formatReply(
                "Aaj kaunsa mood hai — Romantic, Party, Lo-Fi, Sad, Workout ya Devotional? Online YouTube par bajau ya offline?"
            ),
            statusBadge = "Choose Mood",
            success = true,
            autoListenFollowUp = true,
            quickReplies = listOf("Romantic YouTube", "Party YouTube", "Lo-Fi Offline", "Sad Hindi", "Workout", "Devotional")
        )
    }

    private fun dispatchMediaKey(audioManager: AudioManager, keyCode: Int) {
        val now = SystemClock.uptimeMillis()
        audioManager.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0))
        audioManager.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0))
    }

    private fun isOpenAppIntent(lower: String): Boolean {
        return Regex("\\b(open|launch|kholo|khol\\s*do|khol|chalu\\s*karo|chalao|start)\\b").containsMatchIn(lower)
    }

    private fun handleOpenApp(lower: String): JarvisActionOutput {
        val rawQuery = lower
            .replace(Regex("\\b(open|launch|start|kholo|khol\\s*do|khol|chalu\\s*karo|chalu|chalao|karo|kar\\s*do|app|application|please|jarvis|friday)\\b"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        if (rawQuery.isBlank()) {
            return fail("Kaunsa app kholna hai, naam boliye.", "Need App Name")
        }

        val aliasMap = mapOf(
            "yt" to "youtube",
            "wa" to "whatsapp",
            "whats app" to "whatsapp",
            "insta" to "instagram",
            "fb" to "facebook",
            "maps" to "maps",
            "google maps" to "maps",
            "mail" to "gmail",
            "calc" to "calculator",
            "browser" to "chrome",
            "gallery" to "photos",
            "dialer" to "phone",
            "call app" to "phone"
        )
        val query = aliasMap[rawQuery] ?: rawQuery

        val pm = context.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(mainIntent, 0)
        val match = apps.firstOrNull { info ->
            val label = info.loadLabel(pm).toString().lowercase(Locale.ROOT)
            label == query
        } ?: apps.firstOrNull { info ->
            val label = info.loadLabel(pm).toString().lowercase(Locale.ROOT)
            label.contains(query) || query.contains(label) || info.activityInfo.packageName.lowercase(Locale.ROOT).contains(query)
        }

        if (match == null) {
            return fail("$rawQuery app phone me install nahi mila.", "App Not Found")
        }

        val launchIntent = pm.getLaunchIntentForPackage(match.activityInfo.packageName)
            ?: return fail("$rawQuery launch nahi ho paya.", "Launch Failed")
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launchIntent)
        val appLabel = match.loadLabel(pm).toString()
        return ok("$appLabel khol raha hoon.", "Opened $appLabel")
    }

    private fun findContactByName(query: String): Pair<String, String>? {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_CONTACTS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return null

        val target = transliterateDevanagariBasic(query).trim().lowercase(Locale.ROOT)
        if (target.isBlank()) return null

        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        var bestFuzzy: Pair<String, String>? = null
        var bestDist = Int.MAX_VALUE

        context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            null,
            null,
            null
        )?.use { cursor ->
            while (cursor.moveToNext()) {
                val name = cursor.getString(0)?.trim().orEmpty()
                val phone = cursor.getString(1)?.trim().orEmpty()
                if (name.isBlank() || phone.isBlank()) continue
                val lowerName = transliterateDevanagariBasic(name).lowercase(Locale.ROOT)

                if (lowerName == target || lowerName.contains(target)) {
                    return name to phone
                }

                // Fuzzy phonetic / Levenshtein match against first name and full name
                val words = lowerName.split(Regex("\\s+")).filter { it.isNotBlank() }
                val minWordDist = (words + lowerName).minOfOrNull { levenshtein(it, target) } ?: Int.MAX_VALUE
                val maxAllowed = if (target.length <= 4) 1 else 2
                if (minWordDist <= maxAllowed && minWordDist < bestDist) {
                    bestDist = minWordDist
                    bestFuzzy = name to phone
                }
            }
        }
        return bestFuzzy
    }

    private fun transliterateDevanagariBasic(input: String): String {
        val commonWords = mapOf(
            "राम" to "ram",
            "मम्मी" to "mom",
            "माँ" to "mom",
            "मां" to "mom",
            "पापा" to "papa",
            "ऑफिस" to "office",
            "घर" to "home",
            "प्रिया" to "priya",
            "राहुल" to "rahul",
            "अमित" to "amit",
            "अजय" to "ajay",
            "रोहित" to "rohit",
            "विकास" to "vikas",
            "सूरज" to "suraj",
            "कॉल" to "call",
            "फोन" to "phone",
            "लगाओ" to "lagao",
            "करो" to "karo",
            "को" to "ko"
        )
        var text = input
        for ((hi, en) in commonWords) {
            if (text.contains(hi)) text = text.replace(hi, en)
        }
        return text
    }

    private fun levenshtein(a: String, b: String): Int {
        if (a == b) return 0
        if (a.isEmpty()) return b.length
        if (b.isEmpty()) return a.length
        val prev = IntArray(b.length + 1) { it }
        val curr = IntArray(b.length + 1)
        for (i in 1..a.length) {
            curr[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                curr[j] = minOf(
                    curr[j - 1] + 1,
                    prev[j] + 1,
                    prev[j - 1] + cost
                )
            }
            System.arraycopy(curr, 0, prev, 0, b.length + 1)
        }
        return prev[b.length]
    }

    private fun readRecentMissedCallCount(): Int {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.READ_CALL_LOG
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) return 0
        val since = System.currentTimeMillis() - 24L * 60L * 60L * 1000L
        var count = 0
        runCatching {
            context.contentResolver.query(
                CallLog.Calls.CONTENT_URI,
                arrayOf(CallLog.Calls.TYPE, CallLog.Calls.DATE),
                "${CallLog.Calls.TYPE} = ? AND ${CallLog.Calls.DATE} >= ?",
                arrayOf(CallLog.Calls.MISSED_TYPE.toString(), since.toString()),
                null
            )?.use { cursor ->
                count = cursor.count
            }
        }
        return count
    }

    private fun readBatteryPercent(): Int {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        return if (level >= 0 && scale > 0) (level * 100) / scale else 100
    }

    private fun getSavedReminders(): List<String> {
        val raw = remindersPrefs.getString("items", "").orEmpty()
        return if (raw.isBlank()) emptyList() else raw.split("||").filter { it.isNotBlank() }
    }

    private fun resolveDraftConfirmReply(
        prompt: PendingPrompt.AwaitingDraftConfirm,
        lowerReply: String
    ): JarvisActionOutput {
        val wantsSend = Regex("\\b(haan|ha|han|yes|bhej|bhejo|send|ok|okay|theek|thik|kar\\s*do|confirm|done)\\b")
            .containsMatchIn(lowerReply)
        val wantsCancel = Regex("\\b(nahi|na|no|cancel|mat\\s+bhejo|band|chhodo|rehne\\s+do|stop)\\b")
            .containsMatchIn(lowerReply)

        if (wantsCancel) {
            pendingPrompt = null
            return ok("Theek hai, draft cancel kar diya hai.", "Draft Cancelled")
        }
        if (!wantsSend) {
            return JarvisActionOutput(
                spokenText = profileManager.formatReply("Kya main yeh draft ${prompt.target.ifBlank { prompt.channel }} ko bhej doon? 'Haan bhej do' ya 'Cancel' boliye."),
                statusBadge = "Confirm Draft",
                success = true,
                autoListenFollowUp = true,
                quickReplies = listOf("Haan bhej do", "Cancel karo")
            )
        }

        pendingPrompt = null
        return when (prompt.channel.lowercase(Locale.ROOT)) {
            "email" -> {
                val emailAddress = if (prompt.target.contains("@")) {
                    prompt.target
                } else if (prompt.target.isNotBlank()) {
                    findEmailByContactName(prompt.target)
                } else {
                    null
                }
                val intent = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:${emailAddress.orEmpty()}")).apply {
                    if (prompt.subject.isNotBlank()) putExtra(Intent.EXTRA_SUBJECT, prompt.subject)
                    putExtra(Intent.EXTRA_TEXT, prompt.message)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                runCatching {
                    context.startActivity(intent)
                    ok("${prompt.target.ifBlank { "Email" }} ke liye draft Gmail me ready kar diya hai.", "Email Ready")
                }.getOrElse {
                    fail("Email app open nahi ho paya.", "Email Error")
                }
            }
            "sms" -> handleSms("sms ${prompt.target} ${prompt.message}".trim())
            else -> handleWhatsApp("whatsapp ${prompt.target} ${prompt.message}".trim())
        }
    }

    private fun tryHandleOfflineVault(cleaned: String, lower: String): JarvisActionOutput? {
        // 1. Camera Vision trigger ("Camera se dekh kar batao", "Photo dekh kar batao", "Is bill/dawai ko padho")
        if (Regex("\\b(dekh\\s+kar\\s+batao|camera\\s+vision|photo\\s+se\\s+batao|what\\s+is\\s+in\\s+front|identify\\s+this|scan\\s+this)\\b").containsMatchIn(lower)) {
            return JarvisActionOutput(
                spokenText = profileManager.formatReply("Camera khol raha hoon — photo click karein, main dekh kar bataunga."),
                statusBadge = "Camera Vision",
                success = true,
                requestsCameraVision = true,
                visionPrompt = cleaned
            )
        }

        // 2. Long-Term Memory Save ("Hamesha yaad rakhna ...", "Remember that ...")
        val rememberMatch = Regex(
            "(?:hamesha\\s+yaad\\s+rakhna|yaad\\s+rakhna|yaad\\s+rakho|remember\\s+that|save\\s+to\\s+memory)\\s*(?:ki|that|:)?\\s*(.+)",
            RegexOption.IGNORE_CASE
        ).find(cleaned)
        if (rememberMatch != null) {
            val fact = rememberMatch.groupValues.getOrNull(1)?.trim().orEmpty()
            if (fact.length >= 3) {
                val saved = vault.rememberFact("", fact, "personal")
                return ok("Hamesha ke liye yaad rakh liya: ${saved.fact}.", "Memory Saved")
            }
        }

        // 3. Long-Term Memory Recall ("Meri memories dikhao", "Kya yaad hai")
        if (Regex("\\b(meri\\s+memor(?:y|ies)|saved\\s+memor(?:y|ies)|kya\\s+yaad\\s+hai|show\\s+my\\s+memories)\\b").containsMatchIn(lower)) {
            val all = vault.recallMemories("")
            return if (all.isEmpty()) {
                ok("Abhi koi personal memory save nahi hai. Boliye: 'Yaad rakhna meri bike number...'", "0 Memories")
            } else {
                ok("Mujhe yeh yaad hai: ${all.take(4).joinToString(". ") { it.fact }}.", "${all.size} Memories")
            }
        }

        // 4. Voice Expense Logging ("Aaj 250 rupaye khana par kharch kiye", "Spent 450 on petrol")
        val expHi = Regex("(?:aaj\\s+)?(?:rs\\.?|₹)?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:rupaye|rupees|rs\\.?|₹)?\\s+(?:ka|ke|ki|par|pe|mein|me)?\\s*(.+?)\\s*(?:kharch|kharcha|spent|lag\\s+gaye|diye|paid)", RegexOption.IGNORE_CASE).find(cleaned)
        val expEn = Regex("(?:spent|paid|expense|kharch\\s+kiye?)\\s+(?:rs\\.?|₹)?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:rupaye|rupees|rs\\.?|₹)?\\s*(?:on|for|ka|ke|par|pe)?\\s*(.*)", RegexOption.IGNORE_CASE).find(cleaned)
        val expMatch = expHi ?: expEn
        if (expMatch != null && Regex("\\b(kharch|kharcha|spent|paid|expense|rupaye|rupees|₹)\\b").containsMatchIn(lower)) {
            val amt = expMatch.groupValues.getOrNull(1)?.toDoubleOrNull() ?: 0.0
            val noteRaw = expMatch.groupValues.getOrNull(2)?.trim().orEmpty()
            if (amt > 0.0) {
                val cat = when {
                    Regex("food|khana|chai|coffee|lunch|dinner|breakfast|swiggy|zomato|snack|sabzi", RegexOption.IGNORE_CASE).containsMatchIn(noteRaw) -> "food"
                    Regex("petrol|diesel|auto|cab|uber|ola|metro|bus|train|ticket|travel|fuel", RegexOption.IGNORE_CASE).containsMatchIn(noteRaw) -> "travel"
                    Regex("bill|electricity|bijli|recharge|wifi|rent|gas|water", RegexOption.IGNORE_CASE).containsMatchIn(noteRaw) -> "bills"
                    Regex("shop|kapde|shoes|amazon|flipkart|mall|gift", RegexOption.IGNORE_CASE).containsMatchIn(noteRaw) -> "shopping"
                    Regex("medicine|dawai|doctor|hospital|gym|health", RegexOption.IGNORE_CASE).containsMatchIn(noteRaw) -> "health"
                    else -> "other"
                }
                val entry = vault.logExpense(amt, cat, noteRaw.ifBlank { cat })
                val amtStr = if (entry.amount % 1.0 == 0.0) entry.amount.toInt().toString() else String.format(Locale.US, "%.2f", entry.amount)
                return ok("$amtStr rupaye (${entry.note}) aapke ${entry.category} kharche me note kar liye hain.", "Expense ₹$amtStr")
            }
        }

        // 5. Expense Summary ("Aaj ka kharcha batao", "Is mahine kitna kharch hua")
        if (Regex("\\b(kharcha\\s+batao|kitna\\s+kharch|expense\\s+summary|total\\s+spent|how\\s+much\\s+did\\s+i\\s+spend)\\b").containsMatchIn(lower)) {
            val scope = when {
                lower.contains("aaj") || lower.contains("today") -> "today"
                lower.contains("all") || lower.contains("total") || lower.contains("saara") -> "all"
                else -> "month"
            }
            return ok(vault.summarizeExpenses(scope), "Expense Summary")
        }

        // 6. Daily Habit Tracker ("Workout habit done", "Meri habits batao")
        if (Regex("\\b(habits?\\s+batao|my\\s+habits|streak\\s+batao|habit\\s+status)\\b").containsMatchIn(lower)) {
            return ok(vault.habitStatusSummary(), "Daily Habits")
        }
        val habitDoneMatch = Regex("(.+?)\\s+(?:habit\\s+)?(?:done|complete|ho\\s+gaya|kar\\s+liya)\\b", RegexOption.IGNORE_CASE).find(cleaned)
        if (habitDoneMatch != null && Regex("\\b(habit|workout|gym|meditation|reading|walk|running|paani|water|study)\\b").containsMatchIn(lower)) {
            val name = habitDoneMatch.groupValues.getOrNull(1)?.replace(Regex("\\b(aaj|mera|meri|my|today)\\b", RegexOption.IGNORE_CASE), "")?.trim().orEmpty()
            if (name.isNotBlank()) {
                val h = vault.markHabitDone(name)
                return ok("Shabash! \"${h.name}\" aaj ke liye complete mark kar diya — streak ab ${h.streak} din hai.", "Streak ${h.streak}d")
            }
        }

        // 7. Exact-Time Speaking Reminder ("10 minute baad yaad dilana pani peena hai")
        val speakRemMin = Regex("(\\d+)\\s*(?:min|minute|minutes)\\s*(?:baad|later|mein|me)?\\s*(?:yaad\\s+dilana|remind\\s+me|bol\\s+dena)\\s*(?:ki|to|about|:)?\\s*(.+)", RegexOption.IGNORE_CASE).find(cleaned)
        if (speakRemMin != null) {
            val mins = speakRemMin.groupValues.getOrNull(1)?.toIntOrNull()?.coerceIn(1, 1440) ?: 10
            val title = speakRemMin.groupValues.getOrNull(2)?.trim().orEmpty()
            if (title.isNotBlank()) {
                val dueMs = vault.computeDueTimeMs(delayMinutes = mins, hour24 = null, minute = null)
                vault.scheduleSpeakingReminder(title, dueMs)
                val timeLabel = SimpleDateFormat("hh:mm a", Locale.getDefault()).format(Date(dueMs))
                return ok("$timeLabel par main aapko bolkar yaad dila dunga: $title.", "Speaking Reminder")
            }
        }

        return null
    }

    private fun ok(body: String, badge: String): JarvisActionOutput =
        JarvisActionOutput(
            spokenText = profileManager.formatReply(body),
            statusBadge = badge,
            success = true
        )

    private fun fail(body: String, badge: String): JarvisActionOutput =
        JarvisActionOutput(
            spokenText = profileManager.formatReply(body),
            statusBadge = badge,
            success = false
        )
}

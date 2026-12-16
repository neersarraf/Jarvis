package com.voiceassist.jarvis.engine

import android.Manifest
import android.app.SearchManager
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
import android.telecom.TelecomManager
import android.telephony.SmsManager
import android.view.KeyEvent
import androidx.core.content.ContextCompat
import com.voiceassist.jarvis.hardware.DeviceHardwareController
import com.voiceassist.jarvis.media.LocalMusicPlayer
import com.voiceassist.jarvis.notifications.AssistantNotificationListenerService
import com.voiceassist.jarvis.ui.JarvisVideoRecorderActivity
import com.voiceassist.jarvis.voice.VoiceProfileManager
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class JarvisActionOutput(
    val spokenText: String,
    val statusBadge: String,
    val success: Boolean = true,
    val autoListenFollowUp: Boolean = false,
    val quickReplies: List<String> = emptyList()
)

private sealed class PendingPrompt {
    data class AwaitingSim(
        val displayName: String,
        val phoneNumber: String,
        val useSpeakerphone: Boolean = false
    ) : PendingPrompt()
    data class AwaitingMusicMood(val preferredSource: String) : PendingPrompt()
}

class JarvisCommandEngine(
    private val context: Context,
    private val profileManager: VoiceProfileManager,
    private val customTriggerStore: CustomTriggerStore = CustomTriggerStore(context),
    private val hardwareController: DeviceHardwareController = DeviceHardwareController(context),
    private val productivityStore: PersonalProductivityStore = PersonalProductivityStore(context)
) {

    private val remindersPrefs = context.getSharedPreferences("jarvis_reminders", Context.MODE_PRIVATE)
    private var pendingPrompt: PendingPrompt? = null

    fun isLiveWebOrWeatherQuery(utterance: String): Boolean {
        val lower = utterance.trim().lowercase(Locale.ROOT)
        return Regex("\\b(weather|mausam|baarish|rain|temperature|forecast|news|khabar|headlines|cricket|match|score|ipl|gold\\s*rate|dollar\\s*rate|google\\s+karo|search\\s+google|who\\s+is|who\\s+won)\\b")
            .containsMatchIn(lower)
    }

    fun clearPendingPrompt() {
        pendingPrompt = null
    }

    fun execute(rawUtterance: String, allowCustomRules: Boolean = true): JarvisActionOutput {
        val cleaned = rawUtterance.trim()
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
            when (activePrompt) {
                is PendingPrompt.AwaitingSim -> return resolveSimReply(activePrompt, lowerReply)
                is PendingPrompt.AwaitingMusicMood -> return resolveMusicMoodReply(activePrompt, cleaned, lowerReply)
            }
        }

        if (allowCustomRules) {
            val customMatch = customTriggerStore.match(cleaned)
            if (customMatch != null) {
                return executeCustomRule(customMatch.rule)
            }
        }

        val rawLower = cleaned.lowercase(Locale.ROOT)
        val wakeMatch = Regex("^(hey\\s+|ok\\s+|okay\\s+|hello\\s+|hi\\s+|suno\\s+)?(jarvis|friday)[,!?.\\s]*")
            .find(rawLower)
        val lower = if (wakeMatch != null) {
            rawLower.removeRange(wakeMatch.range).trim()
        } else {
            rawLower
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

        // 1B. Camera Direct Launch ("Camera open karo" / "Open camera")
        if (isCameraLaunchIntent(lower)) {
            return handleOpenCamera()
        }

        // 1B. Multi-Step Smart Routines (Good Morning, Office Focus, Driving Mode, Good Night)
        tryExecuteSmartRoutine(lower)?.let { return it }

        // 1C. Offline Device & Hardware Controls (Torch, DND, Ringer, Brightness, Wi-Fi, Bluetooth, Battery)
        hardwareController.tryHandleCommand(lower)?.let { hw ->
            return JarvisActionOutput(
                spokenText = profileManager.formatReply(hw.spokenText),
                statusBadge = hw.statusBadge,
                success = hw.success
            )
        }

        // 1D. Notes, Shopping List & Calendar Events
        tryHandleProductivity(cleaned, lower)?.let { return it }

        // 1E. Turn-by-Turn Google Maps Navigation
        tryHandleNavigation(cleaned)?.let { return it }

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
        if (lower.contains("date") || lower.contains("aaj kya tarikh") || lower.contains("din kya")) {
            val dateStr = SimpleDateFormat("EEEE, d MMMM yyyy", Locale.getDefault()).format(Date())
            return ok("Aaj $dateStr hai.", "Date")
        }
        if (lower.contains("battery")) {
            val pct = readBatteryPercent()
            return ok("Phone ki battery abhi $pct percent hai.", "Battery $pct%")
        }

        return ok(
            "Maine suna: $cleaned. Aap bol sakte hain: Call Ram, Torch on karo, Good night Jarvis, Shopping list me doodh add karo, Airport ka rasta dikhao, ya Aaj Delhi ka mausam kaisa hai?",
            "Jarvis Help"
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
            lower.contains("फोन")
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
            context.startActivity(intent)
            ok("${contact?.first ?: targetName} ka WhatsApp chat message ke saath khol diya.", "WhatsApp Opened")
        }.getOrElse {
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
        if (lower.contains("offline") || lower.contains("local")) return null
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

package com.voiceassist.jarvis.engine

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.SystemClock
import android.provider.AlarmClock
import android.provider.CallLog
import android.provider.ContactsContract
import android.telephony.SmsManager
import android.view.KeyEvent
import androidx.core.content.ContextCompat
import com.voiceassist.jarvis.notifications.AssistantNotificationListenerService
import com.voiceassist.jarvis.voice.VoiceProfileManager
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class JarvisActionOutput(
    val spokenText: String,
    val statusBadge: String,
    val success: Boolean = true
)

class JarvisCommandEngine(
    private val context: Context,
    private val profileManager: VoiceProfileManager,
    private val customTriggerStore: CustomTriggerStore = CustomTriggerStore(context)
) {

    private val remindersPrefs = context.getSharedPreferences("jarvis_reminders", Context.MODE_PRIVATE)

    fun execute(rawUtterance: String, allowCustomRules: Boolean = true): JarvisActionOutput {
        val cleaned = rawUtterance.trim()
        if (cleaned.isEmpty()) {
            return ok("Haan boliye, main sun raha hoon.", "Ready")
        }

        if (allowCustomRules) {
            val customMatch = customTriggerStore.match(cleaned)
            if (customMatch != null) {
                return executeCustomRule(customMatch.rule)
            }
        }

        val lower = cleaned.lowercase(Locale.ROOT)
            .replace(Regex("^(hey\\s+|ok\\s+|hello\\s+)?(jarvis|friday)[,\\s]*"), "")
            .trim()

        if (lower.isEmpty() || lower in listOf("hello", "hi", "namaste", "suno", "sun rahe ho")) {
            val name = profileManager.assistantDisplayName()
            return ok("Main $name hoon, boliye kya kaam karna hai?", "Greeting")
        }

        // 1. Morning Briefing
        if (lower.contains("briefing") || lower.contains("subah ka update") || lower.contains("daily update")) {
            return handleMorningBriefing()
        }

        // 2. Voice Reply to latest or named unread notification via RemoteInput
        if (lower.contains("reply") || lower.contains("jawab do") || lower.contains("jawab bhejo")) {
            return handleNotificationReply(cleaned, lower)
        }

        // 3. Read Unread Emails / WhatsApp / SMS / Messages
        if (isReadInboxIntent(lower)) {
            return handleReadInbox(lower)
        }

        // 4. Phone Call
        if (lower.startsWith("call ") || lower.contains("ko call") || lower.contains("phone lagao") || lower.contains("call karo")) {
            return handleCall(cleaned, lower)
        }

        // 5. WhatsApp Message
        if (lower.startsWith("whatsapp ") || lower.contains("whatsapp bhejo") || lower.contains("whatsapp karo")) {
            return handleWhatsApp(cleaned)
        }

        // 6. Send SMS
        if (lower.startsWith("sms ") || lower.startsWith("send sms ") || lower.contains("message bhejo")) {
            return handleSms(cleaned)
        }

        // 7. Alarm & Timer
        if (lower.contains("alarm")) {
            return handleSetAlarm(lower)
        }
        if (lower.contains("timer")) {
            return handleSetTimer(lower)
        }

        // 8. Reminders
        if (lower.contains("remind") || lower.contains("yaad dilana") || lower.contains("reminder")) {
            return handleReminder(cleaned, lower)
        }

        // 9. Media & Volume Controls
        if (isMediaIntent(lower)) {
            return handleMediaControl(lower)
        }

        // 10. Open Installed App
        if (lower.startsWith("open ") || lower.endsWith(" kholo") || lower.endsWith(" chalao") || lower.contains(" launch ")) {
            return handleOpenApp(lower)
        }

        // 11. Time, Date, Battery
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
            "Maine suna: $cleaned. Aap mujhse unread mails, WhatsApp padhna, reply bhejna, call lagana, alarm, reminder, music ya koi bhi app kholne ko bol sakte hain.",
            "Jarvis Help"
        )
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
            "media_control" -> handleMediaControl(primary.lowercase(Locale.ROOT).ifBlank { "play" })
            else -> ok(primary.ifBlank { "${rule.name} triggered." }, "Custom: ${rule.name}")
        }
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

    private fun handleCall(cleaned: String, lower: String): JarvisActionOutput {
        val rawTarget = cleaned
            .replace(Regex("^(hey\\s+|ok\\s+)?(jarvis|friday)[,\\s]*", RegexOption.IGNORE_CASE), "")
            .replace(Regex("^(call|dial)\\s+", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\s*(ko\\s+)?(call|phone)(\\s+(lagao|karo|milao))?$", RegexOption.IGNORE_CASE), "")
            .trim()

        if (rawTarget.isBlank()) {
            return fail("Kisko call lagana hai, naam ya number boliye.", "Need Contact")
        }

        val directDigits = rawTarget.filter { it.isDigit() || it == '+' }
        val numberToDial: String?
        val displayName: String

        if (directDigits.length >= 6) {
            numberToDial = directDigits
            displayName = directDigits
        } else {
            val contact = findContactByName(rawTarget)
            if (contact == null) {
                return fail(
                    "$rawTarget contacts me nahi mila. Confirm karein ki Contacts permission allow hai.",
                    "Contact Not Found"
                )
            }
            displayName = contact.first
            numberToDial = contact.second
        }

        val hasCallPerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CALL_PHONE
        ) == PackageManager.PERMISSION_GRANTED

        val intent = Intent(if (hasCallPerm) Intent.ACTION_CALL else Intent.ACTION_DIAL).apply {
            data = Uri.parse("tel:${Uri.encode(numberToDial)}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(intent)
            ok("$displayName ko call laga raha hoon.", "Calling $displayName")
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
            lower.contains("gaana") ||
            lower.contains("music") ||
            lower.contains("next song") ||
            lower.contains("agla gaana") ||
            lower.contains("previous song") ||
            lower.contains("pichla gaana") ||
            lower.contains("volume") ||
            lower.contains("awaaz badhao") ||
            lower.contains("awaaz kam")
    }

    private fun handleMediaControl(lower: String): JarvisActionOutput {
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        return when {
            lower.contains("volume up") || lower.contains("volume badhao") || lower.contains("awaaz badhao") -> {
                audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_RAISE, AudioManager.FLAG_SHOW_UI)
                ok("Media volume badha diya hai.", "Volume Up")
            }
            lower.contains("volume down") || lower.contains("volume kam") || lower.contains("awaaz kam") -> {
                audioManager.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
                ok("Media volume kam kar diya hai.", "Volume Down")
            }
            lower.contains("next") || lower.contains("agla") -> {
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_NEXT)
                ok("Agla track chala diya.", "Next Track")
            }
            lower.contains("previous") || lower.contains("pichla") -> {
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_PREVIOUS)
                ok("Pichla track chala diya.", "Previous Track")
            }
            lower.contains("pause") || lower.contains("band") || lower.contains("roko") -> {
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_PAUSE)
                ok("Music pause kar diya.", "Media Paused")
            }
            else -> {
                dispatchMediaKey(audioManager, KeyEvent.KEYCODE_MEDIA_PLAY)
                ok("Music play kar diya.", "Media Playing")
            }
        }
    }

    private fun dispatchMediaKey(audioManager: AudioManager, keyCode: Int) {
        val now = SystemClock.uptimeMillis()
        audioManager.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0))
        audioManager.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0))
    }

    private fun handleOpenApp(lower: String): JarvisActionOutput {
        val query = lower
            .replace(Regex("^(open|launch)\\s+"), "")
            .replace(Regex("\\s+(kholo|chalao|app)$"), "")
            .trim()
        if (query.isBlank()) {
            return fail("Kaunsa app kholna hai, naam boliye.", "Need App Name")
        }

        val pm = context.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(mainIntent, 0)
        val match = apps.firstOrNull { info ->
            val label = info.loadLabel(pm).toString().lowercase(Locale.ROOT)
            label == query || label.contains(query) || info.activityInfo.packageName.lowercase(Locale.ROOT).contains(query)
        }

        if (match == null) {
            return fail("$query app phone me install nahi mila.", "App Not Found")
        }

        val launchIntent = pm.getLaunchIntentForPackage(match.activityInfo.packageName)
            ?: return fail("$query launch nahi ho paya.", "Launch Failed")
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

        val target = query.trim().lowercase(Locale.ROOT)
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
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
                if (name.lowercase(Locale.ROOT).contains(target) && phone.isNotBlank()) {
                    return name to phone
                }
            }
        }
        return null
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

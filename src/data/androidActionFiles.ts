import type { AndroidSourceFile } from './androidConfigFiles';

export const ANDROID_ACTION_FILES: AndroidSourceFile[] = [
  {
    id: 'parser',
    path: 'app/src/main/java/com/voiceassist/app/nlu/CommandParser.kt',
    group: 'NLU & Dispatch',
    language: 'kotlin',
    summary: 'Sealed VoiceCommand hierarchy and regex slot extractor prioritizing WhatsApp ahead of generic SMS/text intents.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.nlu

sealed interface VoiceCommand {
    data class MakeCall(val recipientQuery: String) : VoiceCommand
    data class SendSms(val recipientQuery: String, val message: String) : VoiceCommand
    data class SendWhatsApp(val recipientQuery: String, val message: String) : VoiceCommand
    data class OpenApp(val appNameQuery: String) : VoiceCommand
    data object ConfirmAction : VoiceCommand
    data object CancelAction : VoiceCommand
    data class Unknown(val rawText: String) : VoiceCommand
}

class CommandParser {
    private val prefix = Regex("^(please|hey|ok|okay|can you|could you)\\\\s+", RegexOption.IGNORE_CASE)
    private val callRx = Regex("^(?:call|dial|phone|ring)\\\\s+(.+)$", RegexOption.IGNORE_CASE)
    private val waRx = Regex("^(?:send\\\\s+(?:a\\\\s+)?)?whatsapp(?:\\\\s+message)?\\\\s+(?:to\\\\s+)?(.+?)\\\\s+(?:saying|that|message|:)\\\\s+(.+)$", RegexOption.IGNORE_CASE)
    private val smsRx = Regex("^(?:send\\\\s+(?:an?\\\\s+)?(?:sms|text|message)|text|message)\\\\s+(?:to\\\\s+)?(.+?)\\\\s+(?:saying|that|message|:)\\\\s+(.+)$", RegexOption.IGNORE_CASE)
    private val appRx = Regex("^(?:open|launch|start)\\\\s+(?:the\\\\s+)?(.+?)(?:\\\\s+app)?$", RegexOption.IGNORE_CASE)

    fun parse(raw: String): VoiceCommand {
        val text = raw.trim().replace(prefix, "").trim()
        val lower = text.lowercase()
        if (lower in setOf("yes", "yeah", "confirm", "send it", "proceed")) return VoiceCommand.ConfirmAction
        if (lower in setOf("no", "nope", "cancel", "stop", "never mind")) return VoiceCommand.CancelAction

        waRx.matchEntire(text)?.let { return VoiceCommand.SendWhatsApp(it.groupValues[1].trim(), it.groupValues[2].trim()) }
        smsRx.matchEntire(text)?.let { return VoiceCommand.SendSms(it.groupValues[1].trim(), it.groupValues[2].trim()) }
        callRx.matchEntire(text)?.let { return VoiceCommand.MakeCall(it.groupValues[1].trim()) }
        appRx.matchEntire(text)?.let { return VoiceCommand.OpenApp(it.groupValues[1].trim()) }
        return VoiceCommand.Unknown(raw)
    }
}`,
  },
  {
    id: 'custom-trigger-store',
    path: 'app/src/main/java/com/voiceassist/jarvis/engine/CustomTriggerStore.kt',
    group: 'NLU & Dispatch',
    language: 'kotlin',
    summary: 'SharedPreferences-backed Hinglish & English custom voice trigger matcher supporting exact/contains rules, wake-word stripping, and custom action routing.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.jarvis.engine

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

data class CustomTriggerRule(
    val id: String,
    val name: String,
    val triggers: List<String>,
    val matchMode: String = "contains",
    val actionKind: String = "speak_reply",
    val payloadPrimary: String = "",
    val payloadSecondary: String = "",
    val enabled: Boolean = true
)

data class CustomTriggerMatch(
    val rule: CustomTriggerRule,
    val matchedTrigger: String
)

class CustomTriggerStore(context: Context) {
    private val prefs = context.getSharedPreferences("jarvis_custom_voice_rules", Context.MODE_PRIVATE)

    fun loadRules(): List<CustomTriggerRule> {
        val raw = prefs.getString("rules_json", null)
        if (raw.isNullOrBlank()) {
            val defaults = defaultStarterRules()
            saveAll(defaults)
            return defaults
        }
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val trigArr = obj.optJSONArray("triggers") ?: JSONArray()
                    val triggers = (0 until trigArr.length()).mapNotNull { j ->
                        trigArr.optString(j).trim().takeIf { it.isNotEmpty() }
                    }
                    if (triggers.isEmpty()) continue
                    add(
                        CustomTriggerRule(
                            id = obj.optString("id", "rule-$i"),
                            name = obj.optString("name", "Custom Rule"),
                            triggers = triggers,
                            matchMode = obj.optString("matchMode", "contains"),
                            actionKind = obj.optString("actionKind", "speak_reply"),
                            payloadPrimary = obj.optString("payloadPrimary", ""),
                            payloadSecondary = obj.optString("payloadSecondary", ""),
                            enabled = obj.optBoolean("enabled", true)
                        )
                    )
                }
            }
        }.getOrElse { defaultStarterRules() }
    }

    fun match(rawUtterance: String): CustomTriggerMatch? {
        val normalized = normalizePhrase(rawUtterance)
        if (normalized.isEmpty()) return null
        var bestExact: Pair<CustomTriggerMatch, Int>? = null
        var bestContains: Pair<CustomTriggerMatch, Int>? = null

        for (rule in loadRules()) {
            if (!rule.enabled) continue
            for (trigger in rule.triggers) {
                val normTrigger = normalizePhrase(trigger)
                if (normTrigger.isEmpty()) continue
                if (normalized == normTrigger) {
                    if (bestExact == null || normTrigger.length > bestExact.second) {
                        bestExact = CustomTriggerMatch(rule, trigger) to normTrigger.length
                    }
                } else if (rule.matchMode == "contains" && normalized.contains(normTrigger)) {
                    if (bestContains == null || normTrigger.length > bestContains.second) {
                        bestContains = CustomTriggerMatch(rule, trigger) to normTrigger.length
                    }
                }
            }
        }
        return bestExact?.first ?: bestContains?.first
    }

    private fun saveAll(rules: List<CustomTriggerRule>) {
        val arr = JSONArray()
        for (rule in rules) {
            val trigArr = JSONArray().apply { rule.triggers.forEach { put(it) } }
            arr.put(
                JSONObject()
                    .put("id", rule.id)
                    .put("name", rule.name)
                    .put("triggers", trigArr)
                    .put("matchMode", rule.matchMode)
                    .put("actionKind", rule.actionKind)
                    .put("payloadPrimary", rule.payloadPrimary)
                    .put("payloadSecondary", rule.payloadSecondary)
                    .put("enabled", rule.enabled)
            )
        }
        prefs.edit().putString("rules_json", arr.toString()).apply()
    }

    companion object {
        private val WAKE_RX = Regex("^(?:hey\\\\s+|ok\\\\s+|hello\\\\s+)?(?:jarvis|friday|bhai|suno)[,\\\\s]+", RegexOption.IGNORE_CASE)

        fun normalizePhrase(input: String): String =
            input.trim().replace(WAKE_RX, "").replace(Regex("[.,!?;:'\\"]"), " ")
                .replace(Regex("\\\\s+"), " ").trim().lowercase(Locale.ROOT)

        fun defaultStarterRules(): List<CustomTriggerRule> = listOf(
            CustomTriggerRule(
                id = "rule-seed-morning",
                name = "Subah Start Routine",
                triggers = listOf("Subah ho gayi", "Start my day"),
                actionKind = "run_command",
                payloadPrimary = "Morning briefing sunao"
            ),
            CustomTriggerRule(
                id = "rule-seed-home",
                name = "Reached Home Ping",
                triggers = listOf("Ghar pahunch gaya", "I reached home"),
                actionKind = "send_whatsapp",
                payloadPrimary = "Mom",
                payloadSecondary = "Ghar pahunch gaya safely!"
            )
        )
    }
}`,
  },
  {
    id: 'dispatcher',
    path: 'app/src/main/java/com/voiceassist/app/action/CommandDispatcher.kt',
    group: 'NLU & Dispatch',
    language: 'kotlin',
    summary: 'Executes TelecomManager.placeCall, SmsManager, WhatsApp E.164 deep-links, and launcher intents with strict lock-screen and permission enforcement.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.action

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.ContactsContract
import android.telecom.TelecomManager
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import com.voiceassist.app.accessibility.WhatsAppAccessibilityService
import com.voiceassist.app.nlu.VoiceCommand

data class ExecutionContext(
    val isDeviceLocked: Boolean,
    val allowLockedCalls: Boolean,
    val allowLockedSms: Boolean,
    val isConfirmed: Boolean
)

sealed interface ActionResult {
    data class Success(val spoken: String) : ActionResult
    data class LaunchActivity(val intent: Intent, val spoken: String) : ActionResult
    data class NeedsConfirmation(val command: VoiceCommand, val prompt: String) : ActionResult
    data class Failure(val spoken: String) : ActionResult
}

data class ResolvedContact(val name: String, val phone: String)

class CommandDispatcher(private val context: Context) {

    fun dispatch(command: VoiceCommand, ctx: ExecutionContext): ActionResult = when (command) {
        is VoiceCommand.MakeCall -> handleCall(command, ctx)
        is VoiceCommand.SendSms -> handleSms(command, ctx)
        is VoiceCommand.SendWhatsApp -> handleWhatsApp(command, ctx)
        is VoiceCommand.OpenApp -> handleOpenApp(command, ctx)
        else -> ActionResult.Failure("I did not understand that voice command.")
    }

    @SuppressLint("MissingPermission")
    private fun handleCall(cmd: VoiceCommand.MakeCall, ctx: ExecutionContext): ActionResult {
        if (ctx.isDeviceLocked && !ctx.allowLockedCalls) {
            return ActionResult.Failure("Calling while locked is disabled. Unlock your phone first.")
        }
        if (!granted(Manifest.permission.CALL_PHONE)) {
            return ActionResult.Failure("Phone permission is required to place calls.")
        }
        val contact = resolveContact(cmd.recipientQuery)
            ?: return ActionResult.Failure("Could not find \${cmd.recipientQuery} in your contacts.")

        if (ctx.isDeviceLocked && !ctx.isConfirmed) {
            return ActionResult.NeedsConfirmation(cmd, "Call \${contact.name}? Say yes to confirm.")
        }
        val telecom = context.getSystemService(TelecomManager::class.java)
        telecom.placeCall(Uri.fromParts("tel", contact.phone, null), Bundle())
        return ActionResult.Success("Calling \${contact.name}.")
    }

    private fun handleSms(cmd: VoiceCommand.SendSms, ctx: ExecutionContext): ActionResult {
        if (ctx.isDeviceLocked && !ctx.allowLockedSms) {
            return ActionResult.Failure("Unlock your phone first to send text messages.")
        }
        if (!granted(Manifest.permission.SEND_SMS)) {
            return ActionResult.Failure("SMS permission is required to send text messages.")
        }
        val contact = resolveContact(cmd.recipientQuery)
            ?: return ActionResult.Failure("Could not find \${cmd.recipientQuery} in your contacts.")

        if (!ctx.isConfirmed) {
            return ActionResult.NeedsConfirmation(cmd, "Send SMS to \${contact.name}: \${cmd.message}. Say yes to send.")
        }
        val sms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            context.getSystemService(SmsManager::class.java)
        } else {
            @Suppress("DEPRECATION") SmsManager.getDefault()
        }
        val sentPi = PendingIntent.getBroadcast(
            context, 0, Intent("com.voiceassist.app.SMS_SENT").setPackage(context.packageName),
            PendingIntent.FLAG_IMMUTABLE
        )
        val parts = sms.divideMessage(cmd.message)
        if (parts.size > 1) {
            sms.sendMultipartTextMessage(contact.phone, null, parts, ArrayList(List(parts.size) { sentPi }), null)
        } else {
            sms.sendTextMessage(contact.phone, null, cmd.message, sentPi, null)
        }
        return ActionResult.Success("Message sent to \${contact.name}.")
    }

    private fun handleWhatsApp(cmd: VoiceCommand.SendWhatsApp, ctx: ExecutionContext): ActionResult {
        if (ctx.isDeviceLocked) {
            return ActionResult.Failure("Unlock your phone to send a WhatsApp message.")
        }
        val contact = resolveContact(cmd.recipientQuery)
            ?: return ActionResult.Failure("Could not find \${cmd.recipientQuery} in your contacts.")

        val digits = contact.phone.filter { it.isDigit() }
        val waIntent = Intent(Intent.ACTION_VIEW).apply {
            data = Uri.parse("https://api.whatsapp.com/send?phone=\$digits&text=\${Uri.encode(cmd.message)}")
            setPackage("com.whatsapp")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (WhatsAppAccessibilityService.isRunning) {
            WhatsAppAccessibilityService.armOneShotSend(cmd.message)
        }
        return ActionResult.LaunchActivity(waIntent, "Opening WhatsApp chat with \${contact.name}.")
    }

    private fun handleOpenApp(cmd: VoiceCommand.OpenApp, ctx: ExecutionContext): ActionResult {
        val pm = context.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val infos = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(launcher, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION") pm.queryIntentActivities(launcher, 0)
        }
        val target = infos.firstOrNull {
            it.loadLabel(pm).toString().contains(cmd.appNameQuery, ignoreCase = true)
        } ?: return ActionResult.Failure("Could not find app \${cmd.appNameQuery}.")

        val launch = pm.getLaunchIntentForPackage(target.activityInfo.packageName)
            ?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ?: return ActionResult.Failure("Unable to launch \${cmd.appNameQuery}.")

        val label = target.loadLabel(pm).toString()
        val spoken = if (ctx.isDeviceLocked) "Unlock your phone to open \$label." else "Opening \$label."
        return ActionResult.LaunchActivity(launch, spoken)
    }

    private fun resolveContact(query: String): ResolvedContact? {
        val digits = query.filter { it.isDigit() || it == '+' }
        if (digits.count { it.isDigit() } >= 5 && query.none { it.isLetter() }) {
            return ResolvedContact(digits, digits)
        }
        if (!granted(Manifest.permission.READ_CONTACTS)) return null
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        context.contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI, projection, null, null, null
        )?.use { c ->
            while (c.moveToNext()) {
                val name = c.getString(0) ?: continue
                val num = c.getString(1) ?: continue
                if (name.contains(query, ignoreCase = true)) {
                    return ResolvedContact(name, num.filter { it.isDigit() || it == '+' })
                }
            }
        }
        return null
    }

    private fun granted(perm: String) =
        ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED
}`,
  },
  {
    id: 'whatsapp-a11y',
    path: 'app/src/main/java/com/voiceassist/app/accessibility/WhatsAppAccessibilityService.kt',
    group: 'Accessibility & UI',
    language: 'kotlin',
    summary: 'Optional opt-in AccessibilityService with time-boxed 8-second one-shot arming for hands-free WhatsApp Send button confirmation.',
    privilegeNote: 'Opt-In Accessibility',
    content: `package com.voiceassist.app.accessibility

import android.accessibilityservice.AccessibilityService
import android.os.SystemClock
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/**
 * Optional helper for hands-free WhatsApp auto-send.
 * Subject to Google Play Accessibility API policy; default flow uses Intent deep-link only.
 */
class WhatsAppAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile var isRunning = false
            private set
        @Volatile private var armedUntilMs = 0L
        @Volatile private var expectedDraft: String? = null

        fun armOneShotSend(draftText: String, ttlMs: Long = 8_000L) {
            expectedDraft = draftText
            armedUntilMs = SystemClock.elapsedRealtime() + ttlMs
        }

        private fun disarm() {
            armedUntilMs = 0L
            expectedDraft = null
        }
    }

    override fun onServiceConnected() { isRunning = true }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (SystemClock.elapsedRealtime() > armedUntilMs) {
            disarm()
            return
        }
        val root = rootInActiveWindow ?: return
        val pkg = root.packageName?.toString() ?: return
        if (pkg != "com.whatsapp" && pkg != "com.whatsapp.w4b") return

        val currentDraft = root.findAccessibilityNodeInfosByViewId("\$pkg:id/entry")
            .firstOrNull()?.text?.toString()
        if (expectedDraft != null && currentDraft != expectedDraft) return

        val sendBtn = root.findAccessibilityNodeInfosByViewId("\$pkg:id/send").firstOrNull()
        if (sendBtn != null && sendBtn.isEnabled && sendBtn.isClickable) {
            disarm()
            sendBtn.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        }
    }

    override fun onInterrupt() = disarm()
    override fun onDestroy() { isRunning = false; disarm(); super.onDestroy() }
}`,
  },
  {
    id: 'setup-activity',
    path: 'app/src/main/java/com/voiceassist/app/ui/SetupActivity.kt',
    group: 'Accessibility & UI',
    language: 'kotlin',
    summary: 'Requests RoleManager.ROLE_ASSISTANT and core runtime permissions during onboarding.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.ui

import android.Manifest
import android.app.role.RoleManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts

class SetupActivity : ComponentActivity() {

    private val roleLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { /* Refresh default assistant status in UI */ }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { /* Update permission checklist state */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
    }

    fun requestDefaultAssistantRole() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val rm = getSystemService(RoleManager::class.java)
            if (rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT) &&
                !rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)
            ) {
                roleLauncher.launch(rm.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT))
                return
            }
        }
        startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS))
    }

    fun requestCorePermissions() {
        val perms = buildList {
            add(Manifest.permission.RECORD_AUDIO)
            add(Manifest.permission.READ_CONTACTS)
            add(Manifest.permission.CALL_PHONE)
            add(Manifest.permission.SEND_SMS)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }.toTypedArray()
        permissionLauncher.launch(perms)
    }
}`,
  },
];

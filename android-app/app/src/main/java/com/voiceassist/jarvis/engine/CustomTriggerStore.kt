package com.voiceassist.jarvis.engine

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

data class CustomTriggerRule(
    val id: String,
    val name: String,
    val triggers: List<String>,
    val matchMode: String = "contains", // "contains" | "exact"
    val actionKind: String = "speak_reply", // speak_reply | run_command | call_contact | send_whatsapp | send_sms | set_alarm | open_app | media_control
    val payloadPrimary: String = "",
    val payloadSecondary: String = "",
    val enabled: Boolean = true
)

data class CustomTriggerMatch(
    val rule: CustomTriggerRule,
    val matchedTrigger: String
)

class CustomTriggerStore(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun loadRules(): List<CustomTriggerRule> {
        val raw = prefs.getString(KEY_RULES_JSON, null)
        if (raw.isNullOrBlank()) {
            val defaults = defaultStarterRules()
            saveAll(defaults)
            return defaults
        }
        return runCatching {
            val array = JSONArray(raw)
            val result = mutableListOf<CustomTriggerRule>()
            for (i in 0 until array.length()) {
                val obj = array.optJSONObject(i) ?: continue
                val triggersJson = obj.optJSONArray("triggers") ?: JSONArray()
                val triggers = mutableListOf<String>()
                for (j in 0 until triggersJson.length()) {
                    val phrase = triggersJson.optString(j).trim()
                    if (phrase.isNotEmpty()) triggers.add(phrase)
                }
                if (triggers.isEmpty()) continue
                result.add(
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
            result
        }.getOrElse { defaultStarterRules() }
    }

    fun saveRule(rule: CustomTriggerRule): List<CustomTriggerRule> {
        val current = loadRules().toMutableList()
        val idx = current.indexOfFirst { it.id == rule.id }
        if (idx >= 0) {
            current[idx] = rule
        } else {
            current.add(0, rule)
        }
        saveAll(current)
        return current
    }

    fun toggleRule(ruleId: String): List<CustomTriggerRule> {
        val updated = loadRules().map { r ->
            if (r.id == ruleId) r.copy(enabled = !r.enabled) else r
        }
        saveAll(updated)
        return updated
    }

    fun deleteRule(ruleId: String): List<CustomTriggerRule> {
        val updated = loadRules().filterNot { it.id == ruleId }
        saveAll(updated)
        return updated
    }

    fun restoreStarterRules(): List<CustomTriggerRule> {
        val defaults = defaultStarterRules()
        saveAll(defaults)
        return defaults
    }

    fun match(rawUtterance: String): CustomTriggerMatch? {
        val normalizedUtterance = normalizePhrase(rawUtterance)
        if (normalizedUtterance.isEmpty()) return null

        var bestExact: Pair<CustomTriggerMatch, Int>? = null
        var bestContains: Pair<CustomTriggerMatch, Int>? = null

        for (rule in loadRules()) {
            if (!rule.enabled) continue
            for (rawTrigger in rule.triggers) {
                val normalizedTrigger = normalizePhrase(rawTrigger)
                if (normalizedTrigger.isEmpty()) continue

                if (normalizedUtterance == normalizedTrigger) {
                    if (bestExact == null || normalizedTrigger.length > bestExact.second) {
                        bestExact = CustomTriggerMatch(rule, rawTrigger) to normalizedTrigger.length
                    }
                } else if (
                    rule.matchMode.equals("contains", ignoreCase = true) &&
                    normalizedUtterance.contains(normalizedTrigger)
                ) {
                    if (bestContains == null || normalizedTrigger.length > bestContains.second) {
                        bestContains = CustomTriggerMatch(rule, rawTrigger) to normalizedTrigger.length
                    }
                }
            }
        }
        return bestExact?.first ?: bestContains?.first
    }

    fun describeAction(rule: CustomTriggerRule): String = when (rule.actionKind) {
        "speak_reply" -> "Speak: \"${rule.payloadPrimary}\""
        "run_command" -> "Run command: \"${rule.payloadPrimary}\""
        "call_contact" -> "Call ${rule.payloadPrimary}"
        "send_whatsapp" -> "WhatsApp ${rule.payloadPrimary}: \"${rule.payloadSecondary}\""
        "send_sms" -> "SMS ${rule.payloadPrimary}: \"${rule.payloadSecondary}\""
        "set_alarm" -> "Set alarm ${rule.payloadPrimary}"
        "open_app" -> "Open ${rule.payloadPrimary}"
        "media_control" -> "Media: ${rule.payloadPrimary}"
        else -> rule.payloadPrimary
    }

    private fun saveAll(rules: List<CustomTriggerRule>) {
        val array = JSONArray()
        for (rule in rules) {
            val triggersJson = JSONArray()
            rule.triggers.forEach { triggersJson.put(it) }
            val obj = JSONObject()
                .put("id", rule.id)
                .put("name", rule.name)
                .put("triggers", triggersJson)
                .put("matchMode", rule.matchMode)
                .put("actionKind", rule.actionKind)
                .put("payloadPrimary", rule.payloadPrimary)
                .put("payloadSecondary", rule.payloadSecondary)
                .put("enabled", rule.enabled)
            array.put(obj)
        }
        prefs.edit().putString(KEY_RULES_JSON, array.toString()).apply()
    }

    companion object {
        private const val PREFS_NAME = "jarvis_custom_voice_rules"
        private const val KEY_RULES_JSON = "rules_json"

        private val WAKE_PREFIX_REGEX =
            Regex("^(?:hey\\s+|ok\\s+|okay\\s+|hello\\s+)?(?:jarvis|friday|bhai|suno|please)[,\\s]+", RegexOption.IGNORE_CASE)

        fun normalizePhrase(input: String): String =
            input.trim()
                .replace(WAKE_PREFIX_REGEX, "")
                .replace(Regex("[.,!?;:'\"“”‘’]"), " ")
                .replace(Regex("\\s+"), " ")
                .trim()
                .lowercase(Locale.ROOT)

        fun parseTriggerInput(raw: String): List<String> {
            val seen = mutableSetOf<String>()
            val result = mutableListOf<String>()
            for (part in raw.split(Regex("[,\\n]+"))) {
                val trimmed = part.trim()
                val norm = normalizePhrase(trimmed)
                if (trimmed.isNotEmpty() && norm.isNotEmpty() && seen.add(norm)) {
                    result.add(trimmed)
                }
            }
            return result
        }

        fun defaultStarterRules(): List<CustomTriggerRule> = listOf(
            CustomTriggerRule(
                id = "rule-seed-morning",
                name = "Subah Start Routine",
                triggers = listOf("Subah ho gayi", "Start my day"),
                matchMode = "contains",
                actionKind = "run_command",
                payloadPrimary = "Morning briefing sunao",
                enabled = true
            ),
            CustomTriggerRule(
                id = "rule-seed-home",
                name = "Reached Home Ping",
                triggers = listOf("Ghar pahunch gaya", "I reached home"),
                matchMode = "contains",
                actionKind = "send_whatsapp",
                payloadPrimary = "Mom",
                payloadSecondary = "Ghar pahunch gaya safely!",
                enabled = true
            )
        )
    }
}

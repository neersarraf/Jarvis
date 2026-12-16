package com.voiceassist.jarvis.notifications

import android.app.Notification
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.util.concurrent.ConcurrentHashMap

data class CachedMessage(
    val key: String,
    val packageName: String,
    val appLabel: String,
    val sender: String,
    val body: String,
    val timestamp: Long,
    val replyAction: Notification.Action?
)

class AssistantNotificationListenerService : NotificationListenerService() {

    override fun onListenerConnected() {
        super.onListenerConnected()
        listenerConnected = true
        runCatching {
            activeNotifications?.forEach { cacheNotification(it) }
        }
    }

    override fun onListenerDisconnected() {
        listenerConnected = false
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn != null) {
            cacheNotification(sbn)
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        sbn?.key?.let { unreadMessages.remove(it) }
    }

    private fun cacheNotification(sbn: StatusBarNotification) {
        val notification = sbn.notification ?: return
        val pkg = sbn.packageName ?: return

        // Ignore our own foreground/wake notifications and ongoing system bars
        if (pkg == packageName || pkg == "android" || pkg == "com.android.systemui") return
        val isOngoing = (notification.flags and Notification.FLAG_ONGOING_EVENT) != 0 ||
            (notification.flags and Notification.FLAG_FOREGROUND_SERVICE) != 0 ||
            (notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0
        if (isOngoing) return

        val extras = notification.extras ?: return
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val shortText = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val text = bigText.ifBlank { shortText }
        if (sender.isEmpty() && text.isEmpty()) return

        val label = FRIENDLY_PACKAGES[pkg] ?: resolveAppLabel(pkg)

        val replyAction = notification.actions?.firstOrNull { action ->
            action.remoteInputs != null && action.remoteInputs.isNotEmpty()
        }

        unreadMessages[sbn.key] = CachedMessage(
            key = sbn.key,
            packageName = pkg,
            appLabel = label,
            sender = sender.ifBlank { label },
            body = text.ifBlank { "New notification" },
            timestamp = sbn.postTime,
            replyAction = replyAction
        )
    }

    private fun resolveAppLabel(pkg: String): String {
        return runCatching {
            val ai = packageManager.getApplicationInfo(pkg, 0)
            packageManager.getApplicationLabel(ai).toString().trim()
        }.getOrDefault(pkg.substringAfterLast('.').replaceFirstChar { it.uppercase() })
    }

    companion object {
        private val FRIENDLY_PACKAGES = mapOf(
            "com.google.android.gm" to "Gmail",
            "com.whatsapp" to "WhatsApp",
            "com.whatsapp.w4b" to "WhatsApp Business",
            "com.google.android.apps.messaging" to "SMS",
            "com.android.mms" to "SMS",
            "com.samsung.android.messaging" to "SMS",
            "com.google.android.dialer" to "Phone",
            "com.android.server.telecom" to "Phone",
            "com.instagram.android" to "Instagram",
            "org.telegram.messenger" to "Telegram",
            "com.microsoft.office.outlook" to "Outlook",
            "com.phonepe.app" to "PhonePe",
            "net.one97.paytm" to "Paytm",
            "com.google.android.apps.nbu.paisa.user" to "Google Pay",
            "com.truecaller" to "Truecaller"
        )

        @Volatile
        var listenerConnected: Boolean = false
            private set

        private val unreadMessages = ConcurrentHashMap<String, CachedMessage>()

        fun getUnreadMessages(): List<CachedMessage> =
            unreadMessages.values.sortedByDescending { it.timestamp }

        fun replyToMessage(context: Context, messageKey: String, replyText: String): Boolean {
            val cached = unreadMessages[messageKey] ?: return false
            val action = cached.replyAction ?: return false
            val remoteInputs = action.remoteInputs ?: return false
            val remoteInput = remoteInputs.firstOrNull() ?: return false

            val intent = Intent()
            val bundle = Bundle().apply {
                putCharSequence(remoteInput.resultKey, replyText)
            }
            RemoteInput.addResultsToIntent(arrayOf(remoteInput), intent, bundle)
            return runCatching {
                action.actionIntent.send(context, 0, intent)
                unreadMessages.remove(messageKey)
                true
            }.getOrDefault(false)
        }
    }
}

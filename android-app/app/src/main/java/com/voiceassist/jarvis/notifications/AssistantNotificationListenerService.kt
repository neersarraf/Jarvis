package com.voiceassist.jarvis.notifications

import android.app.Notification
import android.app.RemoteInput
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

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val notification = sbn?.notification ?: return
        val pkg = sbn.packageName ?: return
        val label = SUPPORTED_PACKAGES[pkg] ?: return

        val extras = notification.extras ?: return
        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        if (sender.isEmpty() && text.isEmpty()) return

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

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        sbn?.key?.let { unreadMessages.remove(it) }
    }

    companion object {
        private val SUPPORTED_PACKAGES = mapOf(
            "com.google.android.gm" to "Gmail",
            "com.whatsapp" to "WhatsApp",
            "com.whatsapp.w4b" to "WhatsApp Business",
            "com.google.android.apps.messaging" to "SMS",
            "com.android.mms" to "SMS",
            "com.samsung.android.messaging" to "SMS",
            "com.google.android.dialer" to "Phone",
            "com.android.server.telecom" to "Phone"
        )

        private val unreadMessages = ConcurrentHashMap<String, CachedMessage>()

        fun getUnreadMessages(): List<CachedMessage> =
            unreadMessages.values.sortedByDescending { it.timestamp }

        fun replyToMessage(context: android.content.Context, messageKey: String, replyText: String): Boolean {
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

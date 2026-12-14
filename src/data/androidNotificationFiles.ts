import type { AndroidSourceFile } from './androidConfigFiles';

export const ANDROID_NOTIFICATION_FILES: AndroidSourceFile[] = [
  {
    id: 'notification-listener',
    path: 'app/src/main/java/com/voiceassist/app/notifications/AssistantNotificationListenerService.kt',
    group: 'Notifications & Utilities',
    language: 'kotlin',
    summary: 'Captures active Gmail, WhatsApp, and SMS StatusBarNotifications and caches inline RemoteInput actions for spoken readouts and direct voice replies.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.notifications

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.util.concurrent.ConcurrentHashMap

data class CachedMessageNotification(
    val key: String,
    val packageName: String,
    val channel: String,
    val sender: String,
    val subject: String?,
    val body: String,
    val postedAtMs: Long,
    val replyAction: Notification.Action?
)

/**
 * [USER-AUTHORIZED] Enabled by user in Settings > Notification Access.
 * Reads incoming Gmail, WhatsApp, and SMS alerts and stores their RemoteInput
 * reply PendingIntents so Jarvis can read and reply hands-free.
 */
class AssistantNotificationListenerService : NotificationListenerService() {

    companion object {
        private val SUPPORTED_PACKAGES = mapOf(
            "com.google.android.gm" to "gmail",
            "com.whatsapp" to "whatsapp",
            "com.whatsapp.w4b" to "whatsapp",
            "com.google.android.apps.messaging" to "sms"
        )

        private val activeCache = ConcurrentHashMap<String, CachedMessageNotification>()

        fun getUnreadMessages(channelFilter: String? = null, senderQuery: String? = null): List<CachedMessageNotification> {
            return activeCache.values
                .filter { msg ->
                    (channelFilter == null || channelFilter == "all" || msg.channel == channelFilter) &&
                        (senderQuery.isNullOrBlank() || msg.sender.contains(senderQuery, ignoreCase = true))
                }
                .sortedByDescending { it.postedAtMs }
        }
    }

    override fun onListenerConnected() {
        activeNotifications?.forEach { cacheIfSupported(it) }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        cacheIfSupported(sbn)
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification) {
        activeCache.remove(sbn.key)
    }

    private fun cacheIfSupported(sbn: StatusBarNotification) {
        val channel = SUPPORTED_PACKAGES[sbn.packageName] ?: return
        val extras = sbn.notification.extras ?: return

        val sender = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val subText = extras.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()?.trim()

        if (sender.isBlank() || (bigText.isNullOrBlank() && text.isBlank())) return

        val replyAction = sbn.notification.actions?.firstOrNull { action ->
            action.remoteInputs?.isNotEmpty() == true
        }

        activeCache[sbn.key] = CachedMessageNotification(
            key = sbn.key,
            packageName = sbn.packageName,
            channel = channel,
            sender = sender,
            subject = if (channel == "gmail") text else subText,
            body = bigText ?: text,
            postedAtMs = sbn.postTime,
            replyAction = replyAction
        )
    }
}`,
  },
  {
    id: 'remote-input-reply',
    path: 'app/src/main/java/com/voiceassist/app/notifications/RemoteInputReplyManager.kt',
    group: 'Notifications & Utilities',
    language: 'kotlin',
    summary: 'Dispatches direct inline replies to WhatsApp, SMS, and Gmail notifications via RemoteInput.addResultsToIntent without opening the app UI.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.notifications

import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Bundle

/**
 * Replies directly to an active messaging notification using Android's official
 * RemoteInput API — Play Store compliant and works without AccessibilityService.
 */
object RemoteInputReplyManager {

    fun sendInlineReply(
        context: Context,
        target: CachedMessageNotification,
        replyText: String
    ): Boolean {
        val action = target.replyAction ?: return false
        val remoteInputs = action.remoteInputs ?: return false
        if (remoteInputs.isEmpty()) return false

        val replyIntent = Intent()
        val resultsBundle = Bundle()
        for (input in remoteInputs) {
            resultsBundle.putCharSequence(input.resultKey, replyText)
        }
        RemoteInput.addResultsToIntent(remoteInputs, replyIntent, resultsBundle)

        return try {
            action.actionIntent.send(context, 0, replyIntent)
            true
        } catch (e: Exception) {
            false
        }
    }
}`,
  },
  {
    id: 'mobile-utilities',
    path: 'app/src/main/java/com/voiceassist/app/action/MobileUtilityExecutor.kt',
    group: 'Notifications & Utilities',
    language: 'kotlin',
    summary: 'Sets alarms hands-free via AlarmClock.ACTION_SET_ALARM (EXTRA_SKIP_UI=true) and controls media playback via AudioManager.dispatchMediaKeyEvent.',
    privilegeNote: 'User-Authorized',
    content: `package com.voiceassist.app.action

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.provider.AlarmClock
import android.view.KeyEvent

/**
 * Handles mobile utility commands that safely execute even while the phone is locked.
 */
class MobileUtilityExecutor(private val context: Context) {

    fun setAlarm(hour24: Int, minute: Int, label: String) {
        val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
            putExtra(AlarmClock.EXTRA_HOUR, hour24)
            putExtra(AlarmClock.EXTRA_MINUTES, minute)
            putExtra(AlarmClock.EXTRA_MESSAGE, label)
            putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }

    fun dispatchMediaControl(action: String) {
        val keyCode = when (action) {
            "play" -> KeyEvent.KEYCODE_MEDIA_PLAY
            "pause" -> KeyEvent.KEYCODE_MEDIA_PAUSE
            "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
            "previous" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
            else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
        }
        val audioManager = context.getSystemService(AudioManager::class.java)
        audioManager.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, keyCode))
        audioManager.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, keyCode))
    }
}`,
  },
];

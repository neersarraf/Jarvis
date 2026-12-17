package com.voiceassist.jarvis.accessibility

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class WhatsAppAccessibilityService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (!pendingExplicitSend) return
        if (System.currentTimeMillis() > armedUntilMs) {
            pendingExplicitSend = false
            return
        }
        val root = rootInActiveWindow ?: return
        val sendButton = SEND_VIEW_IDS.asSequence()
            .flatMap { id -> runCatching { root.findAccessibilityNodeInfosByViewId(id) }.getOrDefault(emptyList()).asSequence() }
            .firstOrNull { it.isClickable && it.isEnabled }
            ?: return
        pendingExplicitSend = false
        armedUntilMs = 0L
        sendButton.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    override fun onInterrupt() {
        pendingExplicitSend = false
        armedUntilMs = 0L
    }

    companion object {
        private val SEND_VIEW_IDS = listOf("com.whatsapp:id/send", "com.whatsapp.w4b:id/send")

        @Volatile
        var pendingExplicitSend: Boolean = false

        @Volatile
        private var armedUntilMs: Long = 0L

        fun armAutoSend(windowMs: Long = 12_000L) {
            armedUntilMs = System.currentTimeMillis() + windowMs.coerceIn(2_000L, 20_000L)
            pendingExplicitSend = true
        }
    }
}

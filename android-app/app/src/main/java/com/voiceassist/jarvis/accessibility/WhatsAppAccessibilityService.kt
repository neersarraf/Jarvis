package com.voiceassist.jarvis.accessibility

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

class WhatsAppAccessibilityService : AccessibilityService() {

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (!pendingExplicitSend) return
        val root = rootInActiveWindow ?: return
        val sendButtons = root.findAccessibilityNodeInfosByViewId("com.whatsapp:id/send")
        val sendButton = sendButtons.firstOrNull { it.isClickable && it.isEnabled } ?: return
        pendingExplicitSend = false
        sendButton.performAction(AccessibilityNodeInfo.ACTION_CLICK)
    }

    override fun onInterrupt() {
        pendingExplicitSend = false
    }

    companion object {
        @Volatile
        var pendingExplicitSend: Boolean = false
    }
}

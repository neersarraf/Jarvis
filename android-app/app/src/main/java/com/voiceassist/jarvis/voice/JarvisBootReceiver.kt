package com.voiceassist.jarvis.voice

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat

/**
 * Auto-restarts the Hands-Free Background Wake Service after phone reboot
 * when the user has enabled Hey Jarvis Wake Mode.
 */
class JarvisBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val profile = VoiceProfileManager(context).load()
        val hasMic = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (profile.wakeWordEnabled && hasMic) {
            runCatching { JarvisWakeForegroundService.start(context) }
        }
    }
}

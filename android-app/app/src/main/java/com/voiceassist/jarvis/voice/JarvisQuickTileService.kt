package com.voiceassist.jarvis.voice

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.annotation.RequiresApi
import com.voiceassist.jarvis.ui.SetupActivity

/**
 * Quick Settings Tile so the user can wake Jarvis with one tap from the notification shade or lock screen.
 */
@RequiresApi(Build.VERSION_CODES.N)
class JarvisQuickTileService : TileService() {

    override fun onStartListening() {
        super.onStartListening()
        qsTile?.apply {
            state = if (JarvisWakeForegroundService.isRunning) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
            label = "Hey Jarvis"
            updateTile()
        }
    }

    override fun onClick() {
        super.onClick()
        val intent = Intent(this, SetupActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra(JarvisWakeForegroundService.EXTRA_WAKE_UTTERANCE, "Hey Jarvis")
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val pi = PendingIntent.getActivity(
                this,
                4102,
                intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            startActivityAndCollapse(pi)
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}

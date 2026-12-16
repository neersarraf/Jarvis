package com.voiceassist.jarvis.voice

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.annotation.RequiresApi
import androidx.core.content.ContextCompat

/**
 * Quick Settings Tile so the user can wake Jarvis with one tap from any screen or lock screen:
 * speaks "Yes Boss, bataiye" and immediately opens the background command mic without leaving the current app.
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
        val hasMic = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        if (hasMic) {
            JarvisWakeForegroundService.triggerListenNow(this)
            qsTile?.apply {
                state = Tile.STATE_ACTIVE
                updateTile()
            }
        }
    }
}

package com.voiceassist.jarvis.hardware

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import java.util.Locale

data class HardwareActionResult(
    val spokenText: String,
    val statusBadge: String,
    val success: Boolean = true
)

class DeviceHardwareController(private val context: Context) {

    private var torchEnabled: Boolean = false

    fun tryHandleCommand(lower: String): HardwareActionResult? {
        val wantsOff = Regex("\\b(off|band|close|disable|stop|hatao|hatado|mute)\\b").containsMatchIn(lower)
        val wantsOn = Regex("\\b(on|chalu|chalo|start|enable|open|jalao|jalo)\\b").containsMatchIn(lower)

        // 1. Flashlight / Torch
        if (Regex("\\b(torch|flashlight|flash\\s*light|light\\s+jalao|light\\s+band)\\b").containsMatchIn(lower)) {
            val target = when {
                wantsOff -> false
                wantsOn -> true
                else -> !torchEnabled
            }
            return setFlashlight(target)
        }

        // 2. Do Not Disturb
        if (Regex("\\b(dnd|do\\s+not\\s+disturb|disturb\\s+mat)\\b").containsMatchIn(lower)) {
            val target = when {
                wantsOff -> false
                wantsOn -> true
                else -> true
            }
            return setDoNotDisturb(target)
        }

        // 3. Ringer Mode (Silent / Vibrate / Normal)
        if (Regex("\\b(silent|vibrate|ring\\s*mode|normal\\s*mode|phone\\s+silent|sound\\s+normal)\\b").containsMatchIn(lower)) {
            val mode = when {
                lower.contains("vibrate") -> AudioManager.RINGER_MODE_VIBRATE
                lower.contains("ring") || lower.contains("normal") -> AudioManager.RINGER_MODE_NORMAL
                else -> AudioManager.RINGER_MODE_SILENT
            }
            return setRingerMode(mode)
        }

        // 4. Screen Brightness
        if (Regex("\\b(brightness|bright|dim\\s+screen|screen\\s+dim|screen\\s+light)\\b").containsMatchIn(lower)) {
            val numMatch = Regex("\\b(\\d{1,3})\\s*%?").find(lower)
            val pct = when {
                numMatch != null -> numMatch.groupValues[1].toIntOrNull()?.coerceIn(10, 100) ?: 60
                Regex("\\b(full|max|100|zyada|high)\\b").containsMatchIn(lower) -> 100
                Regex("\\b(low|dim|minimum|kam|decrease|down)\\b").containsMatchIn(lower) -> 20
                else -> 80
            }
            return setBrightnessPercent(pct)
        }

        // 5. Wi-Fi Settings Panel (Android 10+ compliant)
        if (Regex("\\b(wi-?fi|wifi)\\b").containsMatchIn(lower)) {
            return openWifiPanel(wantsOff)
        }

        // 6. Bluetooth Settings
        if (Regex("\\b(bluetooth|bt)\\b").containsMatchIn(lower)) {
            return openBluetoothSettings()
        }

        // 7. Mute / Unmute & Volume Percentage (Media / Ring / Alarm)
        if (Regex("\\b(unmute|sound\\s+wapas|awaaz\\s+kholo)\\b").containsMatchIn(lower)) {
            return setMuteState(mute = false)
        }
        if (Regex("\\b(mute|awaaz\\s+band|sound\\s+band|chup\\s+karo)\\b").containsMatchIn(lower) &&
            !lower.contains("video") && !lower.contains("recording") && !lower.contains("torch")
        ) {
            return setMuteState(mute = true)
        }
        if (Regex("\\b(ringtone|ring)\\s+volume\\b").containsMatchIn(lower)) {
            val pct = Regex("\\b(\\d{1,3})\\s*%?").find(lower)?.groupValues?.get(1)?.toIntOrNull()
                ?.coerceIn(0, 100) ?: if (Regex("\\b(full|max|high|zyada)\\b").containsMatchIn(lower)) 100 else 50
            return setStreamVolumePercent(AudioManager.STREAM_RING, pct, "Ringtone")
        }
        if (lower.contains("volume") && Regex("\\b(\\d{1,3})\\s*%?").containsMatchIn(lower)) {
            val pct = Regex("\\b(\\d{1,3})\\s*%?").find(lower)?.groupValues?.get(1)?.toIntOrNull()
                ?.coerceIn(0, 100) ?: 60
            return setMediaVolumePercent(pct)
        }
        if (lower.contains("volume") && Regex("\\b(full|max|100)\\b").containsMatchIn(lower)) {
            return setMediaVolumePercent(100)
        }

        // 8. Auto-Rotation Toggle
        if (Regex("\\b(auto\\s*rotat|screen\\s+rotat|rotation)\\b").containsMatchIn(lower)) {
            val target = when {
                wantsOff -> false
                wantsOn -> true
                else -> true
            }
            return setAutoRotate(target)
        }

        // 9. Quick System Settings Deep-Links (Hotspot, Airplane, Location/GPS, Mobile Data, Battery, Storage, Display, Sound)
        if (Regex("\\b(hotspot|tether|internet\\s+share)\\b").containsMatchIn(lower)) {
            return openSystemSettingsPanel(Settings.ACTION_WIRELESS_SETTINGS, "Hotspot & Wireless settings khol di hain.", "Hotspot Settings")
        }
        if (Regex("\\b(airplane|flight)\\s*mode\\b").containsMatchIn(lower)) {
            return openSystemSettingsPanel(Settings.ACTION_AIRPLANE_MODE_SETTINGS, "Airplane Mode settings khol di hain.", "Airplane Mode")
        }
        if (Regex("\\b(location|gps)\\b").containsMatchIn(lower) &&
            !lower.contains("share") && !lower.contains("rasta") && !lower.contains("navigate")
        ) {
            return openSystemSettingsPanel(Settings.ACTION_LOCATION_SOURCE_SETTINGS, "Location aur GPS settings khol di hain.", "Location Settings")
        }
        if (Regex("\\b(mobile\\s+data|data\\s+setting|cellular|sim\\s+setting)\\b").containsMatchIn(lower)) {
            return openSystemSettingsPanel(Settings.ACTION_DATA_ROAMING_SETTINGS, "Mobile Data aur SIM settings khol di hain.", "Mobile Data")
        }
        if (Regex("\\b(battery\\s+saver|power\\s+saver|battery\\s+setting)\\b").containsMatchIn(lower)) {
            return openSystemSettingsPanel(Settings.ACTION_BATTERY_SAVER_SETTINGS, "Battery Saver settings khol di hain.", "Battery Saver")
        }
        if (Regex("\\b(display\\s+setting|screen\\s+timeout|dark\\s+mode)\\b").containsMatchIn(lower)) {
            return openSystemSettingsPanel(Settings.ACTION_DISPLAY_SETTINGS, "Display aur Dark Mode settings khol di hain.", "Display Settings")
        }
        if (Regex("\\b(sound\\s+setting|ringtone\\s+setting)\\b").containsMatchIn(lower)) {
            return openSystemSettingsPanel(Settings.ACTION_SOUND_SETTINGS, "Sound aur Ringtone settings khol di hain.", "Sound Settings")
        }

        // 10. Phone Health, Free Storage & RAM Diagnostics (avoid matching contact names like "Call Ram" or "WhatsApp Ram")
        val isContactOrMediaCmd = Regex("\\b(call|dial|ring|whatsapp|sms|message|bhajan|song|gaana|gana)\\b").containsMatchIn(lower)
        if (!isContactOrMediaCmd && Regex(
                "\\b(phone\\s+health|system\\s+status|kitna\\s+space|kitni\\s+memory|" +
                    "(?:free|check|available|kitna|kitni|phone)\\s+(?:ram|storage|memory)|" +
                    "(?:ram|storage|memory)\\s+(?:kitna|kitni|free|status|batao|check|usage|kitne|khali))\\b"
            ).containsMatchIn(lower)
        ) {
            return readPhoneHealthSummary()
        }

        // 11. Battery & Earbuds Status
        if (Regex("\\b(battery|charge\\s+kitna|charging|device\\s+status|earbuds?)\\b").containsMatchIn(lower)) {
            val (pct, charging) = readBatteryInfo()
            val earbuds = isBluetoothAudioConnected()
            val chargeText = if (charging) "aur phone charge ho raha hai" else ""
            val btMsg = if (earbuds) "Bluetooth earbuds connected hain." else "Bluetooth audio disconnected hai."
            return HardwareActionResult(
                spokenText = "Phone ki battery $pct percent hai $chargeText. $btMsg".replace("  ", " ").trim(),
                statusBadge = "Battery $pct%"
            )
        }

        return null
    }

    fun setMuteState(mute: Boolean): HardwareActionResult {
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val direction = if (mute) AudioManager.ADJUST_MUTE else AudioManager.ADJUST_UNMUTE
        return runCatching {
            audio.adjustStreamVolume(AudioManager.STREAM_MUSIC, direction, AudioManager.FLAG_SHOW_UI)
            HardwareActionResult(
                spokenText = if (mute) "Media sound mute kar diya hai." else "Media sound unmute kar diya hai.",
                statusBadge = if (mute) "Muted" else "Unmuted"
            )
        }.getOrElse {
            HardwareActionResult("Sound badalne ke liye DND permission chahiye.", "Audio Restricted", false)
        }
    }

    fun setStreamVolumePercent(streamType: Int, percent: Int, label: String): HardwareActionResult {
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVol = audio.getStreamMaxVolume(streamType)
        val target = ((percent.coerceIn(0, 100) / 100f) * maxVol).toInt().coerceIn(0, maxVol)
        return runCatching {
            audio.setStreamVolume(streamType, target, AudioManager.FLAG_SHOW_UI)
            HardwareActionResult("$label volume $percent percent set kar diya hai.", "$label $percent%")
        }.getOrElse {
            HardwareActionResult("$label volume badalne ke liye DND access chahiye.", "Volume Restricted", false)
        }
    }

    fun setAutoRotate(enable: Boolean): HardwareActionResult {
        if (!Settings.System.canWrite(context)) {
            openSystemSettingsPanel(Settings.ACTION_DISPLAY_SETTINGS, "", "")
            return HardwareActionResult(
                spokenText = "Auto-rotate toggle karne ke liye Display settings khol di hain.",
                statusBadge = "Display Settings",
                success = true
            )
        }
        return runCatching {
            Settings.System.putInt(
                context.contentResolver,
                Settings.System.ACCELEROMETER_ROTATION,
                if (enable) 1 else 0
            )
            HardwareActionResult(
                spokenText = if (enable) "Screen auto-rotate on kar diya hai." else "Screen auto-rotate off kar diya hai.",
                statusBadge = if (enable) "Auto-Rotate ON" else "Auto-Rotate OFF"
            )
        }.getOrElse {
            HardwareActionResult("Auto-rotate update karne me problem aayi.", "Rotate Error", false)
        }
    }

    fun openSystemSettingsPanel(action: String, spoken: String, badge: String): HardwareActionResult {
        runCatching {
            context.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }.onFailure {
            runCatching {
                context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
        return HardwareActionResult(spoken, badge)
    }

    fun readPhoneHealthSummary(): HardwareActionResult {
        val (batteryPct, charging) = readBatteryInfo()
        val stat = android.os.StatFs(android.os.Environment.getDataDirectory().path)
        val freeGb = stat.availableBytes / (1024.0 * 1024.0 * 1024.0)
        val totalGb = stat.totalBytes / (1024.0 * 1024.0 * 1024.0)

        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
        val memInfo = android.app.ActivityManager.MemoryInfo()
        am.getMemoryInfo(memInfo)
        val freeRamGb = memInfo.availMem / (1024.0 * 1024.0 * 1024.0)
        val totalRamGb = memInfo.totalMem / (1024.0 * 1024.0 * 1024.0)

        val chargeStr = if (charging) "charging par hai" else "charging par nahi hai"
        val summary = String.format(
            Locale.US,
            "Battery %d percent hai aur %s. Phone storage %.1f GB khali hai (total %.0f GB me se), aur RAM %.1f GB free hai (total %.1f GB me se).",
            batteryPct,
            chargeStr,
            freeGb,
            totalGb,
            freeRamGb,
            totalRamGb
        )
        return HardwareActionResult(
            spokenText = summary,
            statusBadge = String.format(Locale.US, "Free %.1fGB · Bat %d%%", freeGb, batteryPct)
        )
    }

    fun setFlashlight(enable: Boolean): HardwareActionResult {
        return runCatching {
            val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
            val flashCameraId = cameraManager.cameraIdList.firstOrNull { id ->
                val chars = cameraManager.getCameraCharacteristics(id)
                val hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
                val facing = chars.get(CameraCharacteristics.LENS_FACING)
                hasFlash && facing == CameraCharacteristics.LENS_FACING_BACK
            } ?: cameraManager.cameraIdList.firstOrNull { id ->
                cameraManager.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
            }

            if (flashCameraId == null) {
                return HardwareActionResult("Is device me camera flashlight available nahi hai.", "No Torch", false)
            }
            cameraManager.setTorchMode(flashCameraId, enable)
            torchEnabled = enable
            HardwareActionResult(
                spokenText = if (enable) "Torch on kar diya hai." else "Torch band kar diya hai.",
                statusBadge = if (enable) "Torch ON" else "Torch OFF"
            )
        }.getOrElse {
            HardwareActionResult("Torch toggle karne me error aaya: ${it.localizedMessage}", "Torch Error", false)
        }
    }

    fun setDoNotDisturb(enable: Boolean): HardwareActionResult {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (!nm.isNotificationPolicyAccessGranted) {
            runCatching {
                val intent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
            }
            return HardwareActionResult(
                spokenText = "Do Not Disturb control ke liye Notification Policy access allow karein — settings khol di hain.",
                statusBadge = "Need DND Access",
                success = false
            )
        }

        val filter = if (enable) {
            NotificationManager.INTERRUPTION_FILTER_PRIORITY
        } else {
            NotificationManager.INTERRUPTION_FILTER_ALL
        }
        nm.setInterruptionFilter(filter)
        return HardwareActionResult(
            spokenText = if (enable) "Do Not Disturb on kar diya hai." else "Do Not Disturb band kar diya hai.",
            statusBadge = if (enable) "DND ON" else "DND OFF"
        )
    }

    fun setRingerMode(mode: Int): HardwareActionResult {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (mode == AudioManager.RINGER_MODE_SILENT && !nm.isNotificationPolicyAccessGranted) {
            runCatching {
                context.startActivity(
                    Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
            }
            return HardwareActionResult(
                spokenText = "Phone silent karne ke liye DND access ON karein — settings khol di hain.",
                statusBadge = "Need DND Access",
                success = false
            )
        }
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        return runCatching {
            audio.ringerMode = mode
            when (mode) {
                AudioManager.RINGER_MODE_SILENT -> HardwareActionResult("Phone silent mode par kar diya hai.", "Silent")
                AudioManager.RINGER_MODE_VIBRATE -> HardwareActionResult("Phone vibrate mode par set ho gaya hai.", "Vibrate")
                else -> HardwareActionResult("Phone normal ring mode par set kar diya hai.", "Normal Ring")
            }
        }.getOrElse {
            HardwareActionResult(
                spokenText = "Ringer mode badalne ke liye Do Not Disturb access allow karein.",
                statusBadge = "Need DND Access",
                success = false
            )
        }
    }

    fun setBrightnessPercent(percent: Int): HardwareActionResult {
        val clamped = percent.coerceIn(10, 100)
        if (!Settings.System.canWrite(context)) {
            runCatching {
                val intent = Intent(
                    Settings.ACTION_MANAGE_WRITE_SETTINGS,
                    Uri.parse("package:${context.packageName}")
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(intent)
            }
            return HardwareActionResult(
                spokenText = "Screen brightness badalne ke liye Modify System Settings allow karein — settings khol di hain.",
                statusBadge = "Need Write Settings",
                success = false
            )
        }

        return runCatching {
            val rawValue = ((clamped / 100f) * 255f).toInt().coerceIn(20, 255)
            Settings.System.putInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS_MODE,
                Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL
            )
            Settings.System.putInt(
                context.contentResolver,
                Settings.System.SCREEN_BRIGHTNESS,
                rawValue
            )
            HardwareActionResult("Screen brightness $clamped percent set kar di hai.", "Brightness $clamped%")
        }.getOrElse {
            HardwareActionResult("Brightness set karne me problem aayi.", "Brightness Error", false)
        }
    }

    fun setMediaVolumePercent(percent: Int): HardwareActionResult {
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val target = ((percent.coerceIn(0, 100) / 100f) * maxVol).toInt().coerceIn(0, maxVol)
        return runCatching {
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, target, AudioManager.FLAG_SHOW_UI)
            HardwareActionResult("Media volume $percent percent set kar diya hai.", "Volume $percent%")
        }.getOrElse {
            HardwareActionResult("Volume update karne me problem aayi.", "Volume Restricted", false)
        }
    }

    fun openWifiPanel(wantsOff: Boolean): HardwareActionResult {
        val action = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            Settings.Panel.ACTION_WIFI
        } else {
            Settings.ACTION_WIFI_SETTINGS
        }
        runCatching {
            context.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        val msg = if (wantsOff) "Wi-Fi band karne ke liye Wi-Fi panel khol diya hai." else "Wi-Fi panel khol diya hai."
        return HardwareActionResult(msg, "Wi-Fi Panel")
    }

    fun openBluetoothSettings(): HardwareActionResult {
        runCatching {
            context.startActivity(
                Intent(Settings.ACTION_BLUETOOTH_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        }
        return HardwareActionResult("Bluetooth settings khol di hain.", "Bluetooth")
    }

    fun readBatteryInfo(): Pair<Int, Boolean> {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
        val pct = if (level >= 0 && scale > 0) (level * 100) / scale else 100
        return pct to charging
    }

    fun readBatteryPercent(): Int = readBatteryInfo().first

    fun isBluetoothAudioConnected(): Boolean {
        return runCatching {
            val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val outputs = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)
            outputs.any { device ->
                device.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                    device.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                    (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                        device.type == AudioDeviceInfo.TYPE_BLE_HEADSET)
            }
        }.getOrDefault(false)
    }
}

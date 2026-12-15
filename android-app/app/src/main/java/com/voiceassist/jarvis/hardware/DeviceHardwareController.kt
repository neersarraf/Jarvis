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

        // 7. Volume Percentage
        if (lower.contains("volume") && Regex("\\b(\\d{1,3})\\s*%?").containsMatchIn(lower)) {
            val pct = Regex("\\b(\\d{1,3})\\s*%?").find(lower)?.groupValues?.get(1)?.toIntOrNull()
                ?.coerceIn(0, 100) ?: 60
            return setMediaVolumePercent(pct)
        }

        // 8. Battery & Earbuds Status
        if (Regex("\\b(battery|charge\\s+kitna|charging|device\\s+status|earbuds?)\\b").containsMatchIn(lower)) {
            val pct = readBatteryPercent()
            val earbuds = isBluetoothAudioConnected()
            val btMsg = if (earbuds) "Bluetooth earbuds connected hain." else "Bluetooth audio disconnected hai."
            return HardwareActionResult(
                spokenText = "Phone ki battery $pct percent hai. $btMsg",
                statusBadge = "Battery $pct%"
            )
        }

        return null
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
        audio.ringerMode = mode
        return when (mode) {
            AudioManager.RINGER_MODE_SILENT -> HardwareActionResult("Phone silent mode par kar diya hai.", "Silent")
            AudioManager.RINGER_MODE_VIBRATE -> HardwareActionResult("Phone vibrate mode par set ho gaya hai.", "Vibrate")
            else -> HardwareActionResult("Phone normal ring mode par set kar diya hai.", "Normal Ring")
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
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, target, AudioManager.FLAG_SHOW_UI)
        return HardwareActionResult("Media volume $percent percent set kar diya hai.", "Volume $percent%")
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

    fun readBatteryPercent(): Int {
        val intent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        return if (level >= 0 && scale > 0) (level * 100) / scale else 100
    }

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

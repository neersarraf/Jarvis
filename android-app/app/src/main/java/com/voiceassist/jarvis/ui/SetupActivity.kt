package com.voiceassist.jarvis.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.voiceassist.jarvis.BuildConfig
import com.voiceassist.jarvis.notifications.AssistantNotificationListenerService
import com.voiceassist.jarvis.update.AppUpdateManager
import com.voiceassist.jarvis.update.ReleaseManifest
import com.voiceassist.jarvis.update.UpdateCheckResult
import com.voiceassist.jarvis.voice.SoundCue
import com.voiceassist.jarvis.voice.VoiceGender
import com.voiceassist.jarvis.voice.VoiceProfileConfig
import com.voiceassist.jarvis.voice.VoiceProfileManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class SetupActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    private val uiScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private lateinit var profileManager: VoiceProfileManager
    private lateinit var updateManager: AppUpdateManager
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    private lateinit var updateStatusText: TextView
    private lateinit var downloadProgress: ProgressBar
    private lateinit var installNowButton: Button
    private lateinit var inboxStatusText: TextView

    private var latestAvailableManifest: ReleaseManifest? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        profileManager = VoiceProfileManager(this)
        updateManager = AppUpdateManager(this)
        tts = TextToSpeech(this, this)

        setContentView(buildContentView())
        checkUpdates(autoShowDialog = true)
    }

    override fun onResume() {
        super.onResume()
        refreshInboxSummary()
    }

    override fun onInit(status: Int) {
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) {
            tts?.let { profileManager.applyToTts(it) }
        }
    }

    override fun onDestroy() {
        uiScope.cancel()
        tts?.stop()
        tts?.shutdown()
        super.onDestroy()
    }

    private fun buildContentView(): View {
        val rootScroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#0B1220"))
        }
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(32), dp(20), dp(36))
        }
        rootScroll.addView(container)

        container.addView(makeHeading("Jarvis Voice Assistant", 24f))
        container.addView(
            makeSubtext(
                "Installed v${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE}) • Repo: ${BuildConfig.GITHUB_REPO}"
            )
        )

        // 1. Auto-Update Card
        val updateCard = makeCard()
        updateCard.addView(makeHeading("Auto-Update from GitHub", 17f))
        updateStatusText = makeSubtext("Checking GitHub Releases for new version...")
        updateCard.addView(updateStatusText)

        downloadProgress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            visibility = View.GONE
        }
        updateCard.addView(downloadProgress)

        val checkBtn = makeButton("Check for Update", "#2563EB") {
            checkUpdates(autoShowDialog = true)
        }
        updateCard.addView(checkBtn)

        installNowButton = makeButton("Download & Install Update", "#16A34A") {
            latestAvailableManifest?.let { startDownloadAndInstall(it) }
        }.apply {
            visibility = View.GONE
        }
        updateCard.addView(installNowButton)
        container.addView(updateCard)

        // 2. Voice & Greeting Setup Card
        val currentProfile = profileManager.load()
        val voiceCard = makeCard()
        voiceCard.addView(makeHeading("Voice & Greeting Setup", 17f))
        voiceCard.addView(makeSubtext("Greeting prefix spoken before every reply:"))

        val greetingInput = EditText(this).apply {
            setText(currentProfile.greetingPrefix)
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#94A3B8"))
            hint = "Yes Boss"
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox("#1E293B", "#334155")
        }
        voiceCard.addView(greetingInput, marginTop(8))

        val genderGroup = RadioGroup(this).apply {
            orientation = RadioGroup.HORIZONTAL
        }
        val maleRadio = RadioButton(this).apply {
            id = View.generateViewId()
            text = "Male (Jarvis)"
            setTextColor(Color.WHITE)
            isChecked = currentProfile.gender == VoiceGender.MALE
        }
        val femaleRadio = RadioButton(this).apply {
            id = View.generateViewId()
            text = "Female (Friday)"
            setTextColor(Color.WHITE)
            isChecked = currentProfile.gender == VoiceGender.FEMALE
        }
        genderGroup.addView(maleRadio)
        genderGroup.addView(femaleRadio)
        voiceCard.addView(genderGroup, marginTop(10))

        val soundSwitch = Switch(this).apply {
            text = "Wake & Confirmation Sound Effects"
            setTextColor(Color.WHITE)
            isChecked = currentProfile.soundEffectsEnabled
        }
        voiceCard.addView(soundSwitch, marginTop(8))

        val ownerLockSwitch = Switch(this).apply {
            text = "Owner-Only Voice Lock"
            setTextColor(Color.WHITE)
            isChecked = currentProfile.ownerOnlyVoiceLock
        }
        voiceCard.addView(ownerLockSwitch, marginTop(8))

        voiceCard.addView(makeButton("Save & Test Voice", "#0EA5E9") {
            val newConfig = VoiceProfileConfig(
                greetingPrefix = greetingInput.text.toString(),
                gender = if (femaleRadio.isChecked) VoiceGender.FEMALE else VoiceGender.MALE,
                soundEffectsEnabled = soundSwitch.isChecked,
                ownerOnlyVoiceLock = ownerLockSwitch.isChecked
            )
            profileManager.save(newConfig)
            profileManager.playCue(SoundCue.CONFIRM)
            val testLine = profileManager.formatReply("Jarvis voice profile is ready.")
            speak(testLine)
            Toast.makeText(this, testLine, Toast.LENGTH_SHORT).show()
        })
        container.addView(voiceCard)

        // 3. Unread Inbox Card
        val inboxCard = makeCard()
        inboxCard.addView(makeHeading("Unread Mail & Messages", 17f))
        inboxStatusText = makeSubtext("Grant Notification Access to read Gmail, WhatsApp, and SMS.")
        inboxCard.addView(inboxStatusText)
        inboxCard.addView(makeButton("Read Unread Messages Aloud", "#4F46E5") {
            val unread = AssistantNotificationListenerService.getUnreadMessages()
            val text = if (unread.isEmpty()) {
                profileManager.formatReply("You have no unread messages right now.")
            } else {
                val preview = unread.take(3).joinToString(". ") {
                    "From ${it.sender} on ${it.appLabel}: ${it.body}"
                }
                profileManager.formatReply("You have ${unread.size} unread messages. $preview")
            }
            speak(text)
            Toast.makeText(this, text, Toast.LENGTH_LONG).show()
        })
        container.addView(inboxCard)

        // 4. Permissions & Android Setup Card
        val permCard = makeCard()
        permCard.addView(makeHeading("Android Permissions & Services", 17f))
        permCard.addView(makeButton("Grant Mic, Phone & SMS Permissions", "#334155") {
            requestCorePermissions()
        })
        permCard.addView(makeButton("Set as Default Voice Assistant", "#334155") {
            openSettingsSafe(Settings.ACTION_VOICE_INPUT_SETTINGS)
        })
        permCard.addView(makeButton("Enable Notification Access (Mail/Msg)", "#334155") {
            openSettingsSafe(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        })
        permCard.addView(makeButton("Allow In-App APK Updates", "#334155") {
            updateManager.openInstallPermissionSettings()
        })
        container.addView(permCard)

        return rootScroll
    }

    private fun refreshInboxSummary() {
        val unread = AssistantNotificationListenerService.getUnreadMessages()
        inboxStatusText.text = if (unread.isEmpty()) {
            "0 unread notifications cached. Enable Notification Access below for live Gmail/WhatsApp/SMS reading."
        } else {
            "${unread.size} unread messages ready (latest from ${unread.first().sender} on ${unread.first().appLabel})."
        }
    }

    private fun checkUpdates(autoShowDialog: Boolean) {
        updateStatusText.text = "Checking GitHub Releases..."
        uiScope.launch {
            when (val result = updateManager.checkForUpdate()) {
                is UpdateCheckResult.UpdateAvailable -> {
                    latestAvailableManifest = result.manifest
                    updateStatusText.text =
                        "New version v${result.manifest.versionName} (build ${result.manifest.versionCode}) available!"
                    installNowButton.visibility = View.VISIBLE
                    if (autoShowDialog) {
                        showUpdateDialog(result.manifest)
                    }
                }

                is UpdateCheckResult.UpToDate -> {
                    latestAvailableManifest = null
                    installNowButton.visibility = View.GONE
                    updateStatusText.text =
                        "You are up to date on v${result.currentVersionName} (build ${result.currentVersionCode})."
                }

                is UpdateCheckResult.Error -> {
                    updateStatusText.text = "Update check: ${result.message}"
                }
            }
        }
    }

    private fun showUpdateDialog(manifest: ReleaseManifest) {
        AlertDialog.Builder(this)
            .setTitle("Update Available: v${manifest.versionName}")
            .setMessage("${manifest.releaseNotes}\n\nTap Install Now to download and update directly from GitHub.")
            .setPositiveButton("Install Now") { _, _ ->
                startDownloadAndInstall(manifest)
            }
            .setNegativeButton("Later", null)
            .show()
    }

    private fun startDownloadAndInstall(manifest: ReleaseManifest) {
        if (!updateManager.canInstallPackages()) {
            Toast.makeText(
                this,
                "Please enable 'Allow from this source' for Jarvis, then tap Install again.",
                Toast.LENGTH_LONG
            ).show()
            updateManager.openInstallPermissionSettings()
            return
        }

        downloadProgress.visibility = View.VISIBLE
        downloadProgress.progress = 0
        updateStatusText.text = "Downloading v${manifest.versionName}..."
        installNowButton.isEnabled = false

        uiScope.launch {
            try {
                val apkFile = updateManager.downloadAndVerifyApk(manifest) { pct ->
                    runOnUiThread {
                        downloadProgress.progress = pct
                        updateStatusText.text = "Downloading v${manifest.versionName}... $pct%"
                    }
                }
                updateStatusText.text = "Verified SHA-256. Launching Android installer..."
                updateManager.launchApkInstaller(apkFile)
            } catch (ex: Exception) {
                updateStatusText.text = "Update failed: ${ex.localizedMessage}"
                Toast.makeText(this@SetupActivity, "Update failed: ${ex.localizedMessage}", Toast.LENGTH_LONG).show()
            } finally {
                installNowButton.isEnabled = true
            }
        }
    }

    private fun requestCorePermissions() {
        val perms = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.READ_CALL_LOG,
            Manifest.permission.SEND_SMS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = perms.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            Toast.makeText(this, "All runtime permissions already granted.", Toast.LENGTH_SHORT).show()
        } else {
            ActivityCompat.requestPermissions(this, missing.toTypedArray(), 101)
        }
    }

    private fun openSettingsSafe(action: String) {
        runCatching { startActivity(Intent(action)) }.onFailure {
            startActivity(Intent(Settings.ACTION_SETTINGS))
        }
    }

    private fun speak(text: String) {
        val engine = tts ?: return
        if (!ttsReady) return
        profileManager.applyToTts(engine)
        engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "jarvis_setup_tts")
    }

    private fun makeCard(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(16), dp(16), dp(16))
        background = roundedBox("#111827", "#1F2937")
        layoutParams = marginTop(16)
    }

    private fun makeHeading(text: String, sp: Float): TextView = TextView(this).apply {
        this.text = text
        textSize = sp
        setTextColor(Color.WHITE)
        setTypeface(typeface, Typeface.BOLD)
    }

    private fun makeSubtext(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 13f
        setTextColor(Color.parseColor("#CBD5E1"))
        layoutParams = marginTop(6)
    }

    private fun makeButton(label: String, colorHex: String, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(Color.WHITE)
        background = roundedBox(colorHex, colorHex)
        layoutParams = marginTop(10)
        setOnClickListener { onClick() }
    }

    private fun roundedBox(fillHex: String, strokeHex: String): GradientDrawable = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = dp(10).toFloat()
        setColor(Color.parseColor(fillHex))
        setStroke(dp(1), Color.parseColor(strokeHex))
    }

    private fun marginTop(topDp: Int): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply {
            topMargin = dp(topDp)
        }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}

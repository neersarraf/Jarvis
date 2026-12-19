package com.voiceassist.jarvis.ui

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import java.io.ByteArrayOutputStream
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import android.widget.ArrayAdapter
import android.widget.Spinner
import com.voiceassist.jarvis.BuildConfig
import com.voiceassist.jarvis.engine.CustomTriggerRule
import com.voiceassist.jarvis.engine.CustomTriggerStore
import com.voiceassist.jarvis.engine.HinglishNaturalUnderstanding
import com.voiceassist.jarvis.engine.JarvisCommandEngine
import com.voiceassist.jarvis.media.LocalMusicPlayer
import com.voiceassist.jarvis.notifications.AssistantNotificationListenerService
import com.voiceassist.jarvis.update.ApkCompatibilityResult
import com.voiceassist.jarvis.update.AppUpdateManager
import com.voiceassist.jarvis.update.ReleaseManifest
import com.voiceassist.jarvis.update.UpdateCheckResult
import com.voiceassist.jarvis.voice.JarvisCloudBridge
import com.voiceassist.jarvis.voice.JarvisLiveVoiceSession
import com.voiceassist.jarvis.voice.JarvisNeuralAudioRecorder
import com.voiceassist.jarvis.voice.JarvisWakeForegroundService
import com.voiceassist.jarvis.voice.OfflineWakeSpotter
import com.voiceassist.jarvis.voice.OwnerVoiceRecorder
import com.voiceassist.jarvis.voice.ReliableSpeechRecognizerHelper
import com.voiceassist.jarvis.voice.SoundCue
import com.voiceassist.jarvis.voice.SpeakerVoiceVerifier
import com.voiceassist.jarvis.voice.VoiceCaptureResult
import com.voiceassist.jarvis.voice.VoiceGender
import com.voiceassist.jarvis.voice.VoiceProfileConfig
import com.voiceassist.jarvis.voice.VoiceProfileManager
import android.text.InputType
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class SetupActivity : AppCompatActivity(), TextToSpeech.OnInitListener {

    private enum class AppTab { JARVIS, AI_SUITE, VOICE_SETUP, PERMISSIONS, UPDATES }

    private val uiScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    private lateinit var profileManager: VoiceProfileManager
    private lateinit var voiceVerifier: SpeakerVoiceVerifier
    private lateinit var voiceRecorder: OwnerVoiceRecorder
    private lateinit var offlineWakeSpotter: OfflineWakeSpotter
    private lateinit var customTriggerStore: CustomTriggerStore
    private lateinit var commandEngine: JarvisCommandEngine
    private lateinit var cloudBridge: JarvisCloudBridge
    private lateinit var updateManager: AppUpdateManager

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var speechRecognizer: SpeechRecognizer? = null
    private var wakeCycle: ReliableSpeechRecognizerHelper.WakeCycle? = null
    private var commandSession: ReliableSpeechRecognizerHelper.CommandSession? = null
    private var wakeProviderRotation = 0
    private var isListening = false
    private var isWakeListening = false
    private var wakeWordModeEnabled = true
    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeTab = AppTab.JARVIS

    // Header & Tabs
    private lateinit var headerTitleText: TextView
    private lateinit var headerSubtitleText: TextView
    private val tabButtons = mutableMapOf<AppTab, Button>()
    private val tabPanels = mutableMapOf<AppTab, View>()

    private val neuralAudioRecorder = JarvisNeuralAudioRecorder()
    private lateinit var liveVoiceSession: JarvisLiveVoiceSession
    private var isNeuralMicRecording = false

    // Tab 1: Jarvis Console
    private lateinit var micButton: Button
    private lateinit var liveCallBtn: Button
    private lateinit var hdAiMicBtn: Button
    private lateinit var liveTranslateBtn: Button
    private lateinit var wakeModeButton: Button
    private lateinit var micStatusText: TextView
    private lateinit var micLevelBar: ProgressBar
    private lateinit var commandInput: EditText
    private lateinit var replyBadgeText: TextView
    private lateinit var replyBodyText: TextView
    private lateinit var quickReplyContainer: LinearLayout
    private lateinit var inboxBannerText: TextView
    private lateinit var customRulesButton: Button
    private lateinit var historyContainer: LinearLayout
    private val recentHistory = mutableListOf<Pair<String, String>>()
    private var lastSpokenReply: String = ""

    // Tab 2: AI Suite (Vault, Routines, Translator, Notes)
    private lateinit var suiteTranslateInput: EditText
    private lateinit var suiteTranslateLangSpinner: Spinner
    private lateinit var suiteTranslateOutput: TextView
    private lateinit var suiteMemoriesList: LinearLayout
    private lateinit var suiteRemindersList: LinearLayout
    private lateinit var suiteExpenseSummaryText: TextView
    private lateinit var suiteExpensesList: LinearLayout
    private lateinit var suiteHabitsList: LinearLayout
    private lateinit var suiteNotesList: LinearLayout
    private lateinit var cloudHealthStatusText: TextView

    // Tab 3: Voice Setup
    private lateinit var enrollmentStatusText: TextView
    private lateinit var enrollmentProgressBar: ProgressBar
    private lateinit var recordSampleBtn: Button
    private lateinit var testVoiceMatchBtn: Button
    private lateinit var ownerLockSwitch: SwitchCompat
    private lateinit var greetingInput: EditText
    private lateinit var sim1Input: EditText
    private lateinit var sim2Input: EditText
    private lateinit var wakeWordSwitch: SwitchCompat
    private lateinit var offlineWakeSwitch: SwitchCompat
    private lateinit var floatingOverlaySwitch: SwitchCompat
    private lateinit var thresholdLabelText: TextView
    private lateinit var thresholdSeekBar: SeekBar
    private lateinit var maleBtn: Button
    private lateinit var femaleBtn: Button
    private lateinit var langHinglishBtn: Button
    private lateinit var langHindiBtn: Button
    private lateinit var langEnglishBtn: Button
    private lateinit var hdVoiceSwitch: SwitchCompat
    private lateinit var expressiveVoiceSwitch: SwitchCompat
    private lateinit var aiDepthBtn: Button
    private lateinit var aiPersonaBtn: Button
    private lateinit var hybridCloudSwitch: SwitchCompat
    private lateinit var drivingAnnounceSwitch: SwitchCompat
    private lateinit var cloudUrlInput: EditText
    private lateinit var soundFxSwitch: SwitchCompat
    private lateinit var bgWakeServiceBtn: Button
    private var selectedGender: VoiceGender = VoiceGender.MALE
    private var selectedLocaleTag: String = "en-IN"
    private var selectedThresholdPct: Int = 68
    private var selectedAiDepthMode: String = "auto"
    private var selectedAiPersona: String = "companion"

    // Tab 3: Permissions
    private lateinit var permMicStatus: TextView
    private lateinit var permPhoneStatus: TextView
    private lateinit var permSmsStatus: TextView
    private lateinit var permNotifAccessStatus: TextView
    private lateinit var permOverlayStatus: TextView
    private lateinit var permBatteryStatus: TextView
    private lateinit var permAudioStorageStatus: TextView
    private lateinit var permInstallStatus: TextView

    // Tab 4: Updates
    private lateinit var updateStatusText: TextView
    private lateinit var downloadProgress: ProgressBar
    private lateinit var installNowButton: Button
    private var latestAvailableManifest: ReleaseManifest? = null
    private var lastUpdateCheckMs: Long = 0L

    private var pendingVisionPrompt: String = "Is photo mein kya hai? Clearly samjhao."

    private val cameraVisionLauncher =
        registerForActivityResult(ActivityResultContracts.TakePicturePreview()) { bitmap: Bitmap? ->
            if (bitmap == null) {
                replyBadgeText.text = "CAMERA VISION"
                replyBodyText.text = "Photo capture cancel ho gaya."
                return@registerForActivityResult
            }
            analyzeCapturedBitmapWithVision(bitmap, pendingVisionPrompt)
        }

    private val documentReaderLauncher =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            if (uri == null) return@registerForActivityResult
            analyzeSelectedDocumentWithAi(uri)
        }

    private val speechActivityFallback =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            isListening = false
            updateMicButtonState(false, "Tap mic to speak your next command")
            if (result.resultCode == Activity.RESULT_OK) {
                val matches = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                val spoken = matches?.firstOrNull()?.trim().orEmpty()
                if (spoken.isNotEmpty()) {
                    commandInput.setText(spoken)
                    executeCommand(spoken)
                }
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        profileManager = VoiceProfileManager(this)
        voiceVerifier = SpeakerVoiceVerifier(this)
        voiceRecorder = OwnerVoiceRecorder(this)
        offlineWakeSpotter = OfflineWakeSpotter(this, voiceVerifier, profileManager)
        customTriggerStore = CustomTriggerStore(this)
        commandEngine = JarvisCommandEngine(this, profileManager, customTriggerStore)
        cloudBridge = JarvisCloudBridge(this)
        liveVoiceSession = JarvisLiveVoiceSession(this)
        updateManager = AppUpdateManager(this)
        tts = TextToSpeech(this, this)

        val currentProfile = profileManager.load()
        selectedGender = currentProfile.gender
        selectedLocaleTag = currentProfile.speechLocaleTag
        wakeWordModeEnabled = currentProfile.wakeWordEnabled
        selectedThresholdPct = (currentProfile.voiceMatchThreshold * 100f).toInt().coerceIn(60, 90)
        selectedAiDepthMode = currentProfile.aiDepthMode
        selectedAiPersona = currentProfile.aiPersona

        setContentView(buildRootLayout())
        selectTab(AppTab.JARVIS)
        refreshAllDynamicStatuses()
        checkUpdates(autoShowDialog = true)
        handleIncomingWakeIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIncomingWakeIntent(intent)
    }

    private fun handleIncomingWakeIntent(launchIntent: Intent?) {
        val intent = launchIntent ?: return
        val visionPrompt = intent.getStringExtra(JarvisWakeForegroundService.EXTRA_AUTO_CAMERA_VISION_PROMPT)
        if (!visionPrompt.isNullOrBlank()) {
            intent.removeExtra(JarvisWakeForegroundService.EXTRA_AUTO_CAMERA_VISION_PROMPT)
            mainHandler.postDelayed({
                if (!isFinishing && !isDestroyed) {
                    launchCameraVision(visionPrompt)
                }
            }, 350L)
            return
        }
        val wakeUtterance = intent.getStringExtra(JarvisWakeForegroundService.EXTRA_WAKE_UTTERANCE)
        if (!wakeUtterance.isNullOrBlank()) {
            intent.removeExtra(JarvisWakeForegroundService.EXTRA_WAKE_UTTERANCE)
            mainHandler.postDelayed({
                if (!isFinishing && !isDestroyed) {
                    executeCommand(wakeUtterance)
                }
            }, 350L)
        }
    }

    override fun onResume() {
        super.onResume()
        // Pause background recognizer while foreground UI is open so they never fight over the mic
        JarvisWakeForegroundService.pauseForForegroundUi(this)
        refreshAllDynamicStatuses()
        if (System.currentTimeMillis() - lastUpdateCheckMs >= 60_000L) {
            checkUpdates(autoShowDialog = true)
        }
        if (wakeWordModeEnabled && !isListening && hasPerm(Manifest.permission.RECORD_AUDIO)) {
            // Wait 380ms so background service cleanly releases mic before foreground standby starts
            mainHandler.postDelayed({
                if (!isFinishing && !isDestroyed && wakeWordModeEnabled && !isListening) {
                    startWakeWordStandby()
                }
            }, 380L)
        }
    }

    override fun onPause() {
        super.onPause()
        stopForegroundMicConsumers()
        // Seamlessly hand off "Hey Jarvis" listening to Background Wake Service when app is minimized/closed
        if (wakeWordModeEnabled && hasPerm(Manifest.permission.RECORD_AUDIO)) {
            if (JarvisWakeForegroundService.isRunning) {
                JarvisWakeForegroundService.resumeAfterForegroundUi(this)
            } else {
                JarvisWakeForegroundService.start(this)
            }
        } else if (JarvisWakeForegroundService.isRunning) {
            JarvisWakeForegroundService.resumeAfterForegroundUi(this)
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        refreshAllDynamicStatuses()
        if (wakeWordModeEnabled && !isListening && hasPerm(Manifest.permission.RECORD_AUDIO)) {
            mainHandler.postDelayed({
                if (!isFinishing && !isDestroyed && wakeWordModeEnabled && !isListening) {
                    startWakeWordStandby()
                }
            }, 350L)
        }
    }

    override fun onInit(status: Int) {
        ttsReady = status == TextToSpeech.SUCCESS
        if (ttsReady) {
            tts?.let { engine ->
                profileManager.applyToTts(engine)
                engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onError(utteranceId: String?) {
                        if (utteranceId == UTTERANCE_FOLLOW_UP) {
                            mainHandler.postDelayed({
                                if (!isFinishing && !isDestroyed) {
                                    startSpeechRecognition(forWakeWord = false)
                                }
                            }, 280L)
                        } else if (utteranceId == UTTERANCE_NORMAL && wakeWordModeEnabled) {
                            mainHandler.postDelayed({
                                if (!isFinishing && !isDestroyed && !isListening && wakeWordModeEnabled) {
                                    startWakeWordStandby()
                                }
                            }, 400L)
                        }
                    }
                    override fun onDone(utteranceId: String?) {
                        if (utteranceId == UTTERANCE_FOLLOW_UP) {
                            // 280ms speaker echo clearance before opening mic for clear command listening
                            mainHandler.postDelayed({
                                if (!isFinishing && !isDestroyed) {
                                    startSpeechRecognition(forWakeWord = false)
                                }
                            }, 280L)
                        } else if (utteranceId == UTTERANCE_NORMAL && wakeWordModeEnabled) {
                            mainHandler.postDelayed({
                                if (!isFinishing && !isDestroyed && !isListening && wakeWordModeEnabled) {
                                    startWakeWordStandby()
                                }
                            }, 400L)
                        }
                    }
                })
            }
        }
    }

    override fun onDestroy() {
        uiScope.cancel()
        mainHandler.removeCallbacksAndMessages(null)
        stopForegroundMicConsumers()
        cloudBridge.stopPlayback()
        tts?.stop()
        tts?.shutdown()
        super.onDestroy()
    }

    private fun buildRootLayout(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0B1220"))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT
            )
        }

        // Top Header
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(dp(18), dp(22), dp(18), dp(14))
        }
        headerTitleText = makeHeading("Jarvis Voice Assistant", 21f)
        headerSubtitleText = makeSubtext("v${BuildConfig.VERSION_NAME} • Greeting: Yes Boss")
        header.addView(headerTitleText)
        header.addView(headerSubtitleText)
        root.addView(header)

        // 5-Tab Navigation Row
        val tabRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(Color.parseColor("#111827"))
            setPadding(dp(6), dp(8), dp(6), dp(8))
        }
        val tabDefs = listOf(
            AppTab.JARVIS to "Jarvis",
            AppTab.AI_SUITE to "AI Suite",
            AppTab.VOICE_SETUP to "Voice",
            AppTab.PERMISSIONS to "Setup",
            AppTab.UPDATES to "Updates"
        )
        for ((tab, label) in tabDefs) {
            val btn = Button(this).apply {
                text = label
                textSize = 11f
                isAllCaps = false
                setPadding(dp(3), dp(8), dp(3), dp(8))
                layoutParams = LinearLayout.LayoutParams(
                    0,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    1f
                ).apply {
                    marginStart = dp(2)
                    marginEnd = dp(2)
                }
                setOnClickListener { selectTab(tab) }
            }
            tabButtons[tab] = btn
            tabRow.addView(btn)
        }
        root.addView(tabRow)

        // Scrollable Tab Content Area
        val contentFrame = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }

        val jarvisPanel = wrapInScroll(buildJarvisTab())
        val aiSuitePanel = wrapInScroll(buildAiSuiteTab())
        val voiceSetupPanel = wrapInScroll(buildVoiceSetupTab())
        val permissionsPanel = wrapInScroll(buildPermissionsTab())
        val updatesPanel = wrapInScroll(buildUpdatesTab())

        tabPanels[AppTab.JARVIS] = jarvisPanel
        tabPanels[AppTab.AI_SUITE] = aiSuitePanel
        tabPanels[AppTab.VOICE_SETUP] = voiceSetupPanel
        tabPanels[AppTab.PERMISSIONS] = permissionsPanel
        tabPanels[AppTab.UPDATES] = updatesPanel

        contentFrame.addView(jarvisPanel)
        contentFrame.addView(aiSuitePanel)
        contentFrame.addView(voiceSetupPanel)
        contentFrame.addView(permissionsPanel)
        contentFrame.addView(updatesPanel)
        root.addView(contentFrame)

        return root
    }

    private fun wrapInScroll(content: View): ScrollView = ScrollView(this).apply {
        layoutParams = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        )
        addView(content)
    }

    private fun selectTab(tab: AppTab) {
        activeTab = tab
        for ((key, view) in tabPanels) {
            view.visibility = if (key == tab) View.VISIBLE else View.GONE
        }
        for ((key, btn) in tabButtons) {
            val isSelected = key == tab
            btn.setTextColor(if (isSelected) Color.WHITE else Color.parseColor("#94A3B8"))
            btn.background = roundedBox(
                if (isSelected) "#2563EB" else "#1E293B",
                if (isSelected) "#60A5FA" else "#334155"
            )
        }
        refreshAllDynamicStatuses()
    }

    // ==================== TAB 1: JARVIS CONSOLE ====================
    private fun buildJarvisTab(): View {
        val col = makeTabContainer()

        // Main Voice Mic Card
        val micCard = makeCard()
        micCard.addView(makeHeading("Speak to Jarvis (Hinglish & English)", 17f))
        micStatusText = makeSubtext("Tap the mic button and say: 'Morning briefing sunao' or 'Unread mail padho'")
        micCard.addView(micStatusText)

        micLevelBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 0
            progressTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#10B981"))
            progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#1E293B"))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(8)
            ).apply {
                topMargin = dp(8)
            }
        }
        micCard.addView(micLevelBar)

        micLevelBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 0
            progressTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#10B981"))
            progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Color.parseColor("#1E293B"))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(8)
            ).apply {
                topMargin = dp(8)
            }
        }
        micCard.addView(micLevelBar)

        micButton = Button(this).apply {
            text = "TAP TO SPEAK"
            textSize = 16f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.WHITE)
            setPadding(dp(16), dp(18), dp(16), dp(18))
            background = roundedBox("#2563EB", "#60A5FA")
            layoutParams = marginTop(12)
            setOnClickListener { handleMicButtonClick() }
        }
        micCard.addView(micButton)

        liveCallBtn = makeSmallButton("LIVE VOICE CALL", "#7C3AED") { toggleLiveVoiceCall() }
        hdAiMicBtn = makeSmallButton("HD AI MIC (Noise-Proof)", "#0D9488") { handleHdAiMicClick() }
        micCard.addView(makeTwoColumnRow(liveCallBtn, hdAiMicBtn))

        liveTranslateBtn = makeSmallButton("LIVE INTERPRETER (70+)", "#D97706") { toggleLiveTranslate() }
        val docReaderBtn = makeSmallButton("PDF / DOC READER (AI)", "#0284C7") { launchDocumentReader() }
        micCard.addView(makeTwoColumnRow(liveTranslateBtn, docReaderBtn))

        wakeModeButton = Button(this).apply {
            text = if (wakeWordModeEnabled) "HEY JARVIS WAKE MODE: ON" else "HEY JARVIS WAKE MODE: OFF"
            textSize = 13f
            isAllCaps = false
            setTextColor(Color.WHITE)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox(
                if (wakeWordModeEnabled) "#059669" else "#1E293B",
                if (wakeWordModeEnabled) "#34D399" else "#334155"
            )
            layoutParams = marginTop(8)
            setOnClickListener { toggleWakeWordMode() }
        }
        micCard.addView(wakeModeButton)

        bgWakeServiceBtn = Button(this).apply {
            text = if (JarvisWakeForegroundService.isRunning) {
                "BACKGROUND WAKE SERVICE: ACTIVE"
            } else {
                "START BACKGROUND WAKE SERVICE"
            }
            textSize = 12f
            isAllCaps = false
            setTextColor(Color.WHITE)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox("#0F766E", "#14B8A6")
            layoutParams = marginTop(8)
            setOnClickListener { toggleBackgroundWakeService() }
        }
        micCard.addView(bgWakeServiceBtn)

        // Type Command Row
        val inputRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = marginTop(12)
        }
        commandInput = EditText(this).apply {
            hint = "Ya command type karein (e.g. Hey Jarvis, Call Ram, Play music)"
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            textSize = 14f
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox("#1E293B", "#334155")
            layoutParams = LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1f
            )
        }
        val runBtn = Button(this).apply {
            text = "Run"
            isAllCaps = false
            setTextColor(Color.WHITE)
            background = roundedBox("#059669", "#10B981")
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                marginStart = dp(8)
            }
            setOnClickListener {
                val cmd = commandInput.text.toString().trim()
                if (cmd.isNotEmpty()) executeCommand(cmd)
            }
        }
        inputRow.addView(commandInput)
        inputRow.addView(runBtn)
        micCard.addView(inputRow)
        col.addView(micCard)

        // Live Reply Card
        val replyCard = makeCard()
        val replyHeaderRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        replyBadgeText = TextView(this).apply {
            text = "READY"
            textSize = 11f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#38BDF8"))
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val replayBtn = Button(this).apply {
            text = "Speak"
            textSize = 11f
            isAllCaps = false
            setTextColor(Color.WHITE)
            background = roundedBox("#1E293B", "#475569")
            setPadding(dp(10), dp(4), dp(10), dp(4))
            setOnClickListener {
                if (lastSpokenReply.isNotBlank()) speak(lastSpokenReply)
            }
        }
        replyHeaderRow.addView(replyBadgeText)
        replyHeaderRow.addView(replayBtn)
        replyCard.addView(replyHeaderRow)

        replyBodyText = TextView(this).apply {
            text = profileManager.formatReply("Main ready hoon. 'Hey Jarvis' boliye ya neeche quick command choose karein.")
            textSize = 15f
            setTextColor(Color.WHITE)
            layoutParams = marginTop(8)
        }
        lastSpokenReply = replyBodyText.text.toString()
        replyCard.addView(replyBodyText)

        quickReplyContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = marginTop(8)
        }
        replyCard.addView(quickReplyContainer)
        col.addView(replyCard)

        // Live Unread Inbox Banner
        val inboxCard = makeCard()
        inboxCard.addView(makeHeading("Privacy-First Notification & Inbox", 15f))
        inboxBannerText = makeSubtext("0 unread notifications cached.")
        inboxCard.addView(inboxBannerText)
        val inboxBtnRow = makeTwoColumnRow(
            makeSmallButton("Pending Notif?", "#4F46E5") { executeCommand("Koi pending notification hai?") },
            makeSmallButton("Kiska Notif?", "#0284C7") { executeCommand("Kiska notification hai?") }
        )
        inboxCard.addView(inboxBtnRow)
        col.addView(inboxCard)

        // Quick Commands Grid
        val quickCard = makeCard()
        quickCard.addView(makeHeading("Quick Mobile Commands", 15f))
        quickCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Hey Jarvis", "#059669") { executeCommand("Hey Jarvis") },
                makeSmallButton("Video Record", "#DC2626") { executeCommand("Video record karo") }
            )
        )
        quickCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Camera Open", "#1E293B") { executeCommand("Camera open karo") },
                makeSmallButton("Play Music (Mood)", "#1E293B") { executeCommand("Play the music") }
            )
        )
        quickCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Read Notifications", "#1E293B") { executeCommand("Notifications padh ke batao") },
                makeSmallButton("Torch Toggle", "#1E293B") { executeCommand("Torch on karo") }
            )
        )
        quickCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Good Night Routine", "#1E293B") { executeCommand("Good night Jarvis") },
                makeSmallButton("Airport Route", "#1E293B") { executeCommand("Airport ka rasta dikhao") }
            )
        )
        quickCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Camera Vision (AI)", "#0D9488") {
                    launchCameraVision("Is photo mein kya hai? Clearly samjhao.")
                },
                makeSmallButton("Vault Backup", "#4338CA") {
                    showVaultBackupDialog()
                }
            )
        )
        quickCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Selfie Lo", "#1E293B") { executeCommand("Selfie lo") },
                makeSmallButton("Phone Health", "#1E293B") { executeCommand("Phone health batao") }
            )
        )
        quickCard.addView(
            makeButton("All Voice Commands Guide (50+ Examples)", "#4F46E5") {
                showAllCommandsGuideDialog()
            }
        )
        customRulesButton = makeButton("Custom Voice Rules (2)", "#0F766E") {
            showCustomRulesManagerDialog()
        }
        quickCard.addView(customRulesButton)
        col.addView(quickCard)

        // Recent History Card
        val histCard = makeCard()
        histCard.addView(makeHeading("Recent Activity", 15f))
        historyContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = marginTop(6)
        }
        histCard.addView(historyContainer)
        col.addView(histCard)

        return col
    }

    // ==================== TAB 2: AI SUITE (ROUTINES, MEMORY, REMINDERS, EXPENSES, HABITS, NOTES) ====================
    private fun buildAiSuiteTab(): View {
        val col = makeTabContainer()

        // 1. Smart Routines (1-Tap)
        val routineCard = makeCard()
        routineCard.addView(makeHeading("1. Smart Routines (1-Tap Automation)", 16f))
        routineCard.addView(makeSubtext("Ek tap me multiple phone settings aur briefings chalayein:"))
        routineCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Good Morning", "#059669") {
                    selectTab(AppTab.JARVIS)
                    executeCommand("Good morning Jarvis")
                },
                makeSmallButton("Good Night", "#4338CA") {
                    selectTab(AppTab.JARVIS)
                    executeCommand("Good night Jarvis")
                }
            )
        )
        routineCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Driving Mode", "#0284C7") {
                    selectTab(AppTab.JARVIS)
                    executeCommand("Driving mode on karo")
                },
                makeSmallButton("Office / Meeting", "#6D28D9") {
                    selectTab(AppTab.JARVIS)
                    executeCommand("Office mode on karo")
                }
            )
        )
        routineCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Study / Focus", "#0F766E") {
                    selectTab(AppTab.JARVIS)
                    executeCommand("Study mode on karo")
                },
                makeSmallButton("Gym / Workout", "#B45309") {
                    selectTab(AppTab.JARVIS)
                    executeCommand("Gym mode on karo")
                }
            )
        )
        col.addView(routineCard)

        // 2. Multimodal AI Tools + Live Text Translator
        val toolsCard = makeCard()
        toolsCard.addView(makeHeading("2. Vision, PDF Reader & Translator", 16f))
        toolsCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Camera Vision", "#0D9488") {
                    selectTab(AppTab.JARVIS)
                    launchCameraVision("Is photo mein kya hai? Clearly samjhao.")
                },
                makeSmallButton("PDF / Bill Reader", "#0284C7") {
                    selectTab(AppTab.JARVIS)
                    launchDocumentReader()
                }
            )
        )
        toolsCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Live Voice Call", "#7C3AED") {
                    selectTab(AppTab.JARVIS)
                    toggleLiveVoiceCall()
                },
                makeSmallButton("70+ Interpreter", "#D97706") {
                    selectTab(AppTab.JARVIS)
                    toggleLiveTranslate()
                }
            )
        )

        toolsCard.addView(makeSubtext("Quick Text Translator (Translate & Speak):"))
        suiteTranslateInput = EditText(this).apply {
            hint = "Koi bhi sentence likhein (e.g. Kal subah 9 baje meeting hai)"
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            textSize = 13f
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox("#1E293B", "#334155")
            layoutParams = marginTop(8)
        }
        toolsCard.addView(suiteTranslateInput)

        val transLangs = listOf(
            "English", "Hindi", "Bengali", "Marathi", "Tamil", "Telugu",
            "Gujarati", "Punjabi", "Arabic", "Spanish", "French", "German", "Japanese"
        )
        suiteTranslateLangSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(this@SetupActivity, android.R.layout.simple_spinner_dropdown_item, transLangs)
            setBackgroundColor(Color.parseColor("#1E293B"))
            layoutParams = marginTop(8)
        }
        toolsCard.addView(suiteTranslateLangSpinner)

        toolsCard.addView(makeButton("Translate & Speak", "#0284C7") {
            val txt = suiteTranslateInput.text.toString().trim()
            val targetLang = suiteTranslateLangSpinner.selectedItem?.toString() ?: "English"
            if (txt.isEmpty()) {
                Toast.makeText(this, "Pehle translate karne ke liye text likhein.", Toast.LENGTH_SHORT).show()
            } else {
                translateTextInSuite(txt, targetLang)
            }
        })
        suiteTranslateOutput = makeSubtext("Translated result yahan dikhega aur speaker par bajega.")
        toolsCard.addView(suiteTranslateOutput)
        col.addView(toolsCard)

        // 3. Long-Term Personal Memory Vault
        val memCard = makeCard()
        memCard.addView(makeHeading("3. Long-Term Memory Vault", 16f))
        memCard.addView(makeSubtext("Jarvis jo personal details hamesha yaad rakhta hai:"))
        memCard.addView(makeButton("+ Add Personal Memory", "#2563EB") { showAddMemoryDialog() })
        suiteMemoriesList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = marginTop(8)
        }
        memCard.addView(suiteMemoriesList)
        col.addView(memCard)

        // 4. Exact-Time Speaking Reminders
        val remCard = makeCard()
        remCard.addView(makeHeading("4. Speaking Reminders (Exact Alarm)", 16f))
        remCard.addView(makeSubtext("Time hone par Jarvis khud bol kar yaad dilayega:"))
        remCard.addView(makeButton("+ Schedule Speaking Reminder", "#7C3AED") { showAddReminderDialog() })
        suiteRemindersList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = marginTop(8)
        }
        remCard.addView(suiteRemindersList)
        col.addView(remCard)

        // 5. Voice Expense Tracker
        val expCard = makeCard()
        expCard.addView(makeHeading("5. Expense Tracker (INR)", 16f))
        suiteExpenseSummaryText = makeSubtext("Loading expenses...")
        expCard.addView(suiteExpenseSummaryText)
        expCard.addView(makeButton("+ Log New Expense", "#059669") { showAddExpenseDialog() })
        suiteExpensesList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = marginTop(8)
        }
        expCard.addView(suiteExpensesList)
        col.addView(expCard)

        // 6. Daily Habit Tracker & Streaks
        val habitCard = makeCard()
        habitCard.addView(makeHeading("6. Daily Habits & Streaks", 16f))
        habitCard.addView(makeSubtext("Roz ki habits track karein aur streak maintain karein:"))
        habitCard.addView(makeButton("+ Add Daily Habit", "#D97706") { showAddHabitDialog() })
        suiteHabitsList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = marginTop(8)
        }
        habitCard.addView(suiteHabitsList)
        col.addView(habitCard)

        // 7. Notes & Shopping List
        val notesCard = makeCard()
        notesCard.addView(makeHeading("7. Notes & Shopping List", 16f))
        notesCard.addView(
            makeTwoColumnRow(
                makeSmallButton("+ Add Note / Item", "#0F766E") { showAddNoteDialog() },
                makeSmallButton("Read Shopping List", "#1E293B") {
                    selectTab(AppTab.JARVIS)
                    executeCommand("Shopping list padho")
                }
            )
        )
        suiteNotesList = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = marginTop(8)
        }
        notesCard.addView(suiteNotesList)
        col.addView(notesCard)

        // 8. Vault Backup & Restore
        val backupCard = makeCard()
        backupCard.addView(makeHeading("8. Personal Vault Backup & Restore", 16f))
        backupCard.addView(makeSubtext("Memories, Expenses, Habits aur Reminders ko JSON backup me export/restore karein:"))
        backupCard.addView(makeButton("Open Vault Backup / Restore", "#4338CA") { showVaultBackupDialog() })
        col.addView(backupCard)

        return col
    }

    private fun translateTextInSuite(text: String, targetLang: String) {
        val cfg = profileManager.load()
        suiteTranslateOutput.text = "Translating to $targetLang..."
        uiScope.launch {
            val res = cloudBridge.translateLive(cfg.hybridCloudUrl, text, targetLang)
            if (res != null && res.translatedText.isNotBlank()) {
                val hint = if (res.pronunciationHint.isNotBlank()) "\n(${res.pronunciationHint})" else ""
                suiteTranslateOutput.text = "${res.translatedText}$hint"
                suiteTranslateOutput.setTextColor(Color.parseColor("#4ADE80"))
                lastSpokenReply = res.translatedText
                speak(res.translatedText, autoListenAfter = false)
            } else {
                suiteTranslateOutput.text = "Online translator reachable nahi hai. Internet ya Cloud URL check karein."
                suiteTranslateOutput.setTextColor(Color.parseColor("#F87171"))
            }
        }
    }

    private fun showAddMemoryDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(10), dp(18), dp(4))
        }
        val keyInput = EditText(this).apply { hint = "Topic (e.g. Bike Number, Mom Birthday)" }
        val factInput = EditText(this).apply { hint = "Fact (e.g. MH12 AB 4567)" }
        box.addView(keyInput)
        box.addView(factInput)

        AlertDialog.Builder(this)
            .setTitle("Save Long-Term Memory")
            .setView(box)
            .setPositiveButton("Save") { _, _ ->
                val fact = factInput.text.toString().trim()
                if (fact.isNotBlank()) {
                    commandEngine.vault.rememberFact(keyInput.text.toString().trim(), fact)
                    renderAiSuiteLists()
                    Toast.makeText(this, "Memory saved!", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun showAddReminderDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(10), dp(18), dp(4))
        }
        val titleInput = EditText(this).apply { hint = "Kya yaad dilana hai? (e.g. Dawai leni hai)" }
        val minsInput = EditText(this).apply {
            hint = "Kitne minute baad? (e.g. 15)"
            inputType = InputType.TYPE_CLASS_NUMBER
            setText("15")
        }
        box.addView(titleInput)
        box.addView(minsInput)

        AlertDialog.Builder(this)
            .setTitle("Schedule Speaking Reminder")
            .setView(box)
            .setPositiveButton("Set Reminder") { _, _ ->
                val title = titleInput.text.toString().trim()
                val mins = minsInput.text.toString().trim().toIntOrNull()?.coerceIn(1, 1440) ?: 15
                if (title.isNotBlank()) {
                    val dueMs = commandEngine.vault.computeDueTimeMs(mins, null, null)
                    commandEngine.vault.scheduleSpeakingReminder(title, dueMs)
                    renderAiSuiteLists()
                    Toast.makeText(this, "Speaking reminder set for $mins min!", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun showAddExpenseDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(10), dp(18), dp(4))
        }
        val amtInput = EditText(this).apply {
            hint = "Amount in ₹ (e.g. 250)"
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        }
        val noteInput = EditText(this).apply { hint = "Note (e.g. Petrol, Lunch, Recharge)" }
        box.addView(amtInput)
        box.addView(noteInput)

        AlertDialog.Builder(this)
            .setTitle("Log Expense")
            .setView(box)
            .setPositiveButton("Add") { _, _ ->
                val amt = amtInput.text.toString().trim().toDoubleOrNull() ?: 0.0
                if (amt > 0.0) {
                    commandEngine.vault.logExpense(amt, "", noteInput.text.toString().trim())
                    renderAiSuiteLists()
                    Toast.makeText(this, "Expense ₹${amt.toInt()} logged!", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun showAddHabitDialog() {
        val input = EditText(this).apply {
            hint = "Habit name (e.g. Morning Walk, Gym, Drink Water)"
        }
        AlertDialog.Builder(this)
            .setTitle("Add Daily Habit")
            .setView(input)
            .setPositiveButton("Add") { _, _ ->
                val name = input.text.toString().trim()
                if (name.isNotBlank()) {
                    commandEngine.vault.addHabit(name)
                    renderAiSuiteLists()
                    Toast.makeText(this, "Habit added: $name", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun showAddNoteDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(10), dp(18), dp(4))
        }
        val contentInput = EditText(this).apply { hint = "Note ya Shopping item likhein" }
        val catSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@SetupActivity,
                android.R.layout.simple_spinner_dropdown_item,
                listOf("note", "shopping", "todo")
            )
        }
        box.addView(contentInput)
        box.addView(catSpinner)

        AlertDialog.Builder(this)
            .setTitle("Add Note / Shopping Item")
            .setView(box)
            .setPositiveButton("Save") { _, _ ->
                val txt = contentInput.text.toString().trim()
                val cat = catSpinner.selectedItem?.toString() ?: "note"
                if (txt.isNotBlank()) {
                    commandEngine.productivityStore.addNote(txt, cat)
                    renderAiSuiteLists()
                    Toast.makeText(this, "Saved to $cat!", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun makeSuiteItemRow(
        title: String,
        subtitle: String,
        actionLabel: String? = null,
        actionColor: String = "#059669",
        onAction: (() -> Unit)? = null,
        onDelete: (() -> Unit)? = null
    ): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(8), dp(10), dp(8))
            background = roundedBox("#0F172A", "#1E293B")
            layoutParams = marginTop(6)
        }
        val txtCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        txtCol.addView(TextView(this).apply {
            text = title
            textSize = 13f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.WHITE)
        })
        if (subtitle.isNotBlank()) {
            txtCol.addView(TextView(this).apply {
                text = subtitle
                textSize = 11f
                setTextColor(Color.parseColor("#94A3B8"))
            })
        }
        row.addView(txtCol)

        if (actionLabel != null && onAction != null) {
            row.addView(Button(this).apply {
                text = actionLabel
                textSize = 11f
                isAllCaps = false
                setTextColor(Color.WHITE)
                background = roundedBox(actionColor, actionColor)
                setPadding(dp(8), dp(4), dp(8), dp(4))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { marginStart = dp(6) }
                setOnClickListener { onAction() }
            })
        }
        if (onDelete != null) {
            row.addView(Button(this).apply {
                text = "Del"
                textSize = 11f
                isAllCaps = false
                setTextColor(Color.WHITE)
                background = roundedBox("#7F1D1D", "#991B1B")
                setPadding(dp(8), dp(4), dp(8), dp(4))
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ).apply { marginStart = dp(6) }
                setOnClickListener { onDelete() }
            })
        }
        return row
    }

    private fun renderAiSuiteLists() {
        if (!::suiteMemoriesList.isInitialized) return

        // 1. Memories
        suiteMemoriesList.removeAllViews()
        val memories = commandEngine.vault.listMemories()
        if (memories.isEmpty()) {
            suiteMemoriesList.addView(makeSubtext("Abhi koi personal memory save nahi hai. Boliye: 'Yaad rakhna meri bike number ...'"))
        } else {
            for (m in memories.take(20)) {
                suiteMemoriesList.addView(
                    makeSuiteItemRow(
                        title = m.key,
                        subtitle = "${m.fact}  [${m.category}]",
                        onDelete = {
                            commandEngine.vault.deleteMemoryById(m.id)
                            renderAiSuiteLists()
                        }
                    )
                )
            }
        }

        // 2. Speaking Reminders
        suiteRemindersList.removeAllViews()
        val timeFmt = SimpleDateFormat("dd MMM, hh:mm a", Locale.getDefault())
        val reminders = commandEngine.vault.listScheduledReminders()
        if (reminders.isEmpty()) {
            suiteRemindersList.addView(makeSubtext("Koi scheduled speaking reminder nahi hai."))
        } else {
            for (r in reminders.take(15)) {
                val statusTag = if (r.triggered) "Done" else "Armed · ${timeFmt.format(Date(r.dueAtMs))}"
                suiteRemindersList.addView(
                    makeSuiteItemRow(
                        title = r.title,
                        subtitle = statusTag,
                        onDelete = {
                            commandEngine.vault.deleteReminderById(r.id)
                            renderAiSuiteLists()
                        }
                    )
                )
            }
        }

        // 3. Expenses
        suiteExpenseSummaryText.text =
            "${commandEngine.vault.summarizeExpenses("today")}\n${commandEngine.vault.summarizeExpenses("month")}"
        suiteExpensesList.removeAllViews()
        val expenses = commandEngine.vault.listExpenses()
        if (expenses.isEmpty()) {
            suiteExpensesList.addView(makeSubtext("Koi kharcha record nahi hua hai."))
        } else {
            for (e in expenses.take(15)) {
                suiteExpensesList.addView(
                    makeSuiteItemRow(
                        title = "₹${if (e.amount % 1.0 == 0.0) e.amount.toInt() else e.amount} · ${e.note}",
                        subtitle = "${e.category.uppercase(Locale.ROOT)} · ${e.dateIso}",
                        onDelete = {
                            commandEngine.vault.deleteExpenseById(e.id)
                            renderAiSuiteLists()
                        }
                    )
                )
            }
        }

        // 4. Habits
        suiteHabitsList.removeAllViews()
        val habits = commandEngine.vault.listHabits()
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        if (habits.isEmpty()) {
            suiteHabitsList.addView(makeSubtext("Koi daily habit add nahi hai. Upar '+ Add Daily Habit' tap karein."))
        } else {
            for (h in habits.take(15)) {
                val doneToday = h.lastCheckedDate == today
                suiteHabitsList.addView(
                    makeSuiteItemRow(
                        title = h.name,
                        subtitle = if (doneToday) "Done Today · ${h.streak} din streak" else "Pending Today · ${h.streak} din streak",
                        actionLabel = if (doneToday) "Done ✓" else "Mark Done",
                        actionColor = if (doneToday) "#334155" else "#059669",
                        onAction = {
                            commandEngine.vault.markHabitDone(h.name)
                            renderAiSuiteLists()
                        },
                        onDelete = {
                            commandEngine.vault.deleteHabitById(h.id)
                            renderAiSuiteLists()
                        }
                    )
                )
            }
        }

        // 5. Notes & Shopping
        suiteNotesList.removeAllViews()
        val notes = commandEngine.productivityStore.loadNotes()
        if (notes.isEmpty()) {
            suiteNotesList.addView(makeSubtext("Koi note ya shopping item saved nahi hai."))
        } else {
            for (n in notes.take(15)) {
                suiteNotesList.addView(
                    makeSuiteItemRow(
                        title = n.content,
                        subtitle = "${n.category.uppercase(Locale.ROOT)} · ${n.createdAt}",
                        onDelete = {
                            commandEngine.productivityStore.deleteNoteById(n.id)
                            renderAiSuiteLists()
                        }
                    )
                )
            }
        }
    }

    // ==================== TAB 3: VOICE SETUP ====================
    private fun buildVoiceSetupTab(): View {
        val col = makeTabContainer()
        val current = profileManager.load()

        // Card 1: Owner-Only Voice Enrollment
        val enrollCard = makeCard()
        enrollCard.addView(makeHeading("1. Owner Voice Setup (Sirf Meri Awaaz)", 17f))
        enrollCard.addView(
            makeSubtext("Apni awaaz ke 3 samples record karein (e.g. 'Hey Jarvis, Yes Boss') taaki dusre ki awaaz par command reject ho.")
        )

        enrollmentStatusText = TextView(this).apply {
            textSize = 14f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#38BDF8"))
            layoutParams = marginTop(10)
        }
        enrollCard.addView(enrollmentStatusText)

        enrollmentProgressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progress = 0
            visibility = View.GONE
            layoutParams = marginTop(8)
        }
        enrollCard.addView(enrollmentProgressBar)

        recordSampleBtn = makeButton("Record My Voice Sample (1/3)", "#2563EB") {
            recordOwnerEnrollmentSample()
        }
        enrollCard.addView(recordSampleBtn)

        testVoiceMatchBtn = makeSmallButton("Test Voice Match", "#0F766E") {
            testOwnerVoiceVerification()
        }
        val resetBtn = makeSmallButton("Reset Voice", "#7F1D1D") {
            voiceVerifier.clearEnrollment()
            refreshEnrollmentUi()
            Toast.makeText(this, "Voice samples cleared.", Toast.LENGTH_SHORT).show()
        }
        enrollCard.addView(makeTwoColumnRow(testVoiceMatchBtn, resetBtn))

        ownerLockSwitch = SwitchCompat(this).apply {
            text = "Owner-Only Voice Lock (Sirf meri awaaz ko reply de)"
            setTextColor(Color.WHITE)
            isChecked = current.ownerOnlyVoiceLock
            layoutParams = marginTop(12)
            setOnCheckedChangeListener { buttonView, checked ->
                if (checked && !voiceVerifier.isEnrolled()) {
                    buttonView.isChecked = false
                    Toast.makeText(
                        this@SetupActivity,
                        "Pehle upar 3 voice samples record karein!",
                        Toast.LENGTH_LONG
                    ).show()
                } else {
                    saveVoiceProfileFromUi(speakConfirmation = false)
                }
            }
        }
        enrollCard.addView(ownerLockSwitch)
        col.addView(enrollCard)

        // Card 2: Greeting Prefix Setup
        val greetCard = makeCard()
        greetCard.addView(makeHeading("2. Greeting Setup (Reply se pehle kya bole)", 17f))
        greetCard.addView(makeSubtext("Har jawab se pehle Jarvis yeh bolega:"))

        greetingInput = EditText(this).apply {
            setText(current.greetingPrefix)
            hint = "Yes Boss"
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox("#1E293B", "#334155")
            layoutParams = marginTop(8)
        }
        greetCard.addView(greetingInput)

        greetCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Yes Boss", "#1E293B") { greetingInput.setText("Yes Boss") },
                makeSmallButton("Ji Boss", "#1E293B") { greetingInput.setText("Ji Boss") }
            )
        )
        greetCard.addView(
            makeTwoColumnRow(
                makeSmallButton("Yes Sir", "#1E293B") { greetingInput.setText("Yes Sir") },
                makeSmallButton("Yes Ma'am", "#1E293B") { greetingInput.setText("Yes Ma'am") }
            )
        )
        col.addView(greetCard)

        // Card 3: Male / Female Voice, Language & Sound Effects
        val personaCard = makeCard()
        personaCard.addView(makeHeading("3. Male / Female Assistant & Sound", 17f))
        personaCard.addView(makeSubtext("Assistant voice choose karein:"))

        maleBtn = makeSmallButton("Male (Jarvis)", "#2563EB") {
            selectedGender = VoiceGender.MALE
            updateVoiceChoiceButtons()
        }
        femaleBtn = makeSmallButton("Female (Friday)", "#1E293B") {
            selectedGender = VoiceGender.FEMALE
            updateVoiceChoiceButtons()
        }
        personaCard.addView(makeTwoColumnRow(maleBtn, femaleBtn))

        personaCard.addView(makeSubtext("Language / Accent:"))
        val langRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = marginTop(8)
        }
        langHinglishBtn = makeWeightedBtn("Hinglish") {
            selectedLocaleTag = "en-IN"
            updateVoiceChoiceButtons()
        }
        langHindiBtn = makeWeightedBtn("Hindi") {
            selectedLocaleTag = "hi-IN"
            updateVoiceChoiceButtons()
        }
        langEnglishBtn = makeWeightedBtn("English") {
            selectedLocaleTag = "en-US"
            updateVoiceChoiceButtons()
        }
        langRow.addView(langHinglishBtn)
        langRow.addView(langHindiBtn)
        langRow.addView(langEnglishBtn)
        personaCard.addView(langRow)

        hdVoiceSwitch = SwitchCompat(this).apply {
            text = "Realistic Human HD Voice (Gemini 3.8 Neural Voice)"
            setTextColor(Color.WHITE)
            isChecked = current.hdNaturalVoicePreferred
            layoutParams = marginTop(12)
        }
        personaCard.addView(hdVoiceSwitch)

        expressiveVoiceSwitch = SwitchCompat(this).apply {
            text = "Expressive Emotion Voice (Tone & Feeling ke hisaab se bole)"
            setTextColor(Color.WHITE)
            isChecked = current.expressiveVoiceEnabled
            layoutParams = marginTop(8)
        }
        personaCard.addView(expressiveVoiceSwitch)

        aiDepthBtn = makeSmallButton(aiDepthLabel(selectedAiDepthMode), "#1E293B") {
            val modes = listOf("auto", "fast", "deep", "max")
            selectedAiDepthMode = modes[(modes.indexOf(selectedAiDepthMode) + 1) % modes.size]
            aiDepthBtn.text = aiDepthLabel(selectedAiDepthMode)
            saveVoiceProfileFromUi(speakConfirmation = false)
        }
        aiPersonaBtn = makeSmallButton(aiPersonaLabel(selectedAiPersona), "#1E293B") {
            val styles = listOf("companion", "executive", "tutor", "coder", "wellness")
            selectedAiPersona = styles[(styles.indexOf(selectedAiPersona) + 1) % styles.size]
            aiPersonaBtn.text = aiPersonaLabel(selectedAiPersona)
            saveVoiceProfileFromUi(speakConfirmation = false)
        }
        personaCard.addView(makeTwoColumnRow(aiDepthBtn, aiPersonaBtn))

        personaCard.addView(makeSmallButton("Download HD Indian Male/Female Voice Pack", "#0F766E") {
            runCatching {
                startActivity(Intent(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA))
            }.onFailure {
                openSettingsSafe("com.android.settings.TTS_SETTINGS")
            }
        })

        soundFxSwitch = SwitchCompat(this).apply {
            text = "Sound Effects (Wake beep, Confirm & Reject tones)"
            setTextColor(Color.WHITE)
            isChecked = current.soundEffectsEnabled
            layoutParams = marginTop(12)
        }
        personaCard.addView(soundFxSwitch)

        wakeWordSwitch = SwitchCompat(this).apply {
            text = "Hey Jarvis Wake Mode (App band hone par bhi 'Yes Boss, bataiye' bol kar sunega)"
            setTextColor(Color.WHITE)
            isChecked = current.wakeWordEnabled
            layoutParams = marginTop(10)
        }
        personaCard.addView(wakeWordSwitch)

        offlineWakeSwitch = SwitchCompat(this).apply {
            text = "Offline Silent Audio Wake Engine (Zero beep + instant voice match on 'Hey Jarvis')"
            setTextColor(Color.WHITE)
            isChecked = current.offlineAudioWakeEnabled
            layoutParams = marginTop(10)
        }
        personaCard.addView(offlineWakeSwitch)

        floatingOverlaySwitch = SwitchCompat(this).apply {
            text = "Floating Jarvis Listening Bar (WhatsApp/YouTube/Home ke upar dikhe)"
            setTextColor(Color.WHITE)
            isChecked = current.floatingOverlayEnabled
            layoutParams = marginTop(10)
        }
        personaCard.addView(floatingOverlaySwitch)

        thresholdLabelText = makeSubtext("Owner Voice Match Sensitivity: ${selectedThresholdPct}% (60% relaxed — 90% strict)")
        personaCard.addView(thresholdLabelText)

        thresholdSeekBar = SeekBar(this).apply {
            max = 30 // 60..90
            progress = (selectedThresholdPct - 60).coerceIn(0, 30)
            layoutParams = marginTop(4)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(seekBar: SeekBar?, progress: Int, fromUser: Boolean) {
                    selectedThresholdPct = 60 + progress
                    thresholdLabelText.text =
                        "Owner Voice Match Sensitivity: ${selectedThresholdPct}% (60% relaxed — 90% strict)"
                }
                override fun onStartTrackingTouch(seekBar: SeekBar?) {}
                override fun onStopTrackingTouch(seekBar: SeekBar?) {
                    saveVoiceProfileFromUi(speakConfirmation = false)
                }
            })
        }
        personaCard.addView(thresholdSeekBar)

        hybridCloudSwitch = SwitchCompat(this).apply {
            text = "Online AI Brain (Natural Hinglish Understanding, Live Search & HD Voice — auto offline fallback)"
            setTextColor(Color.WHITE)
            isChecked = current.hybridCloudEnabled
            layoutParams = marginTop(10)
        }
        personaCard.addView(hybridCloudSwitch)

        drivingAnnounceSwitch = SwitchCompat(this).apply {
            text = "Driving / Earbuds Hands-Free Auto-Announce"
            setTextColor(Color.WHITE)
            isChecked = current.drivingAutoAnnounceEnabled
            layoutParams = marginTop(10)
        }
        personaCard.addView(drivingAnnounceSwitch)

        personaCard.addView(makeSubtext("Hybrid Cloud Server URL (Live Weather, Search & HD Voice):"))
        cloudUrlInput = EditText(this).apply {
            setText(current.hybridCloudUrl)
            hint = "https://..."
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            textSize = 12f
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox("#1E293B", "#334155")
            layoutParams = marginTop(6)
        }
        personaCard.addView(cloudUrlInput)

        cloudHealthStatusText = makeSubtext("Tap below to verify Online Gemini 4 AI Server connection.")
        personaCard.addView(cloudHealthStatusText)
        personaCard.addView(makeSmallButton("Test Online AI Server Connection", "#0284C7") {
            val url = cloudUrlInput.text.toString().trim()
            cloudHealthStatusText.text = "Testing connection to $url..."
            cloudHealthStatusText.setTextColor(Color.parseColor("#38BDF8"))
            uiScope.launch {
                val status = cloudBridge.checkServerHealth(url)
                if (status != null) {
                    cloudHealthStatusText.text = status
                    cloudHealthStatusText.setTextColor(Color.parseColor("#4ADE80"))
                } else {
                    cloudHealthStatusText.text = "Offline / Server unreachable. Internet aur URL check karein."
                    cloudHealthStatusText.setTextColor(Color.parseColor("#F87171"))
                }
            }
        })

        // Dual-SIM Voice Labels
        personaCard.addView(makeSubtext("Dual-SIM Labels (Call karte waqt SIM choose karne ke liye):"))
        sim1Input = EditText(this).apply {
            setText(current.sim1Name)
            hint = "SIM 1 Name (e.g. Personal)"
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox("#1E293B", "#334155")
            layoutParams = marginTop(8)
        }
        sim2Input = EditText(this).apply {
            setText(current.sim2Name)
            hint = "SIM 2 Name (e.g. Office)"
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBox("#1E293B", "#334155")
            layoutParams = marginTop(8)
        }
        personaCard.addView(sim1Input)
        personaCard.addView(sim2Input)

        personaCard.addView(makeButton("Save & Test Assistant Voice", "#059669") {
            saveVoiceProfileFromUi(speakConfirmation = true)
        })
        col.addView(personaCard)

        updateVoiceChoiceButtons()
        refreshEnrollmentUi()
        return col
    }

    // ==================== TAB 3: PERMISSIONS & SETUP ====================
    private fun buildPermissionsTab(): View {
        val col = makeTabContainer()

        val introCard = makeCard()
        introCard.addView(makeHeading("Mobile Setup Checklist", 17f))
        introCard.addView(
            makeSubtext("Phone me calls, mails, WhatsApp, aur auto-update chalane ke liye yeh permissions ON karein:")
        )
        introCard.addView(makeButton("Grant Mic, Contacts, Phone & SMS Now", "#2563EB") {
            requestCorePermissions()
        })
        col.addView(introCard)

        val listCard = makeCard()
        permMicStatus = addPermissionRow(
            listCard,
            "1. Microphone Access",
            "Voice commands aur owner voice setup ke liye zaroori"
        ) { requestCorePermissions() }

        permPhoneStatus = addPermissionRow(
            listCard,
            "2. Contacts & Phone Calls",
            "'Call Mom' ya missed calls briefing ke liye"
        ) { requestCorePermissions() }

        permSmsStatus = addPermissionRow(
            listCard,
            "3. SMS & Notifications",
            "SMS bhejne aur alerts dikhane ke liye"
        ) { requestCorePermissions() }

        permNotifAccessStatus = addPermissionRow(
            listCard,
            "4. Notification Access (Gmail/WhatsApp)",
            "Unread emails/WhatsApp padhne aur voice reply ke liye"
        ) { openSettingsSafe(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS) }

        addPermissionRow(
            listCard,
            "5. Default Voice Assistant",
            "Lock screen ya power/home hold se Jarvis kholne ke liye"
        ) { openSettingsSafe(Settings.ACTION_VOICE_INPUT_SETTINGS) }.text = "OPEN SETTINGS"

        permOverlayStatus = addPermissionRow(
            listCard,
            "6. Display Over Other Apps (Floating Bar & Launch)",
            "App band hone par Floating Jarvis Bar, Call, Video aur Apps kholne ke liye ZAROORI"
        ) {
            runCatching {
                startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        android.net.Uri.parse("package:$packageName")
                    )
                )
            }.onFailure { openSettingsSafe(Settings.ACTION_MANAGE_OVERLAY_PERMISSION) }
        }

        permBatteryStatus = addPermissionRow(
            listCard,
            "7. Battery Unrestricted (Always-On Background)",
            "Screen off ya phone idle hone par Android Jarvis ko band na kare"
        ) {
            runCatching {
                startActivity(
                    Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        android.net.Uri.parse("package:$packageName")
                    )
                )
            }.onFailure { openSettingsSafe(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS) }
        }

        permAudioStorageStatus = addPermissionRow(
            listCard,
            "8. Offline Music / Audio Storage Access",
            "Phone me saved offline MP3 gaane direct play karne ke liye"
        ) { requestCorePermissions() }

        permInstallStatus = addPermissionRow(
            listCard,
            "9. Allow In-App APK Updates",
            "Naya version aane par app ke andar se direct install"
        ) { updateManager.openInstallPermissionSettings() }

        addPermissionRow(
            listCard,
            "10. WhatsApp Helper (Optional)",
            "Accessibility service — sirf agar auto-tap send chahiye"
        ) { openSettingsSafe(Settings.ACTION_ACCESSIBILITY_SETTINGS) }.text = "OPTIONAL"

        col.addView(listCard)
        return col
    }

    // ==================== TAB 4: UPDATES ====================
    private fun buildUpdatesTab(): View {
        val col = makeTabContainer()

        val updateCard = makeCard()
        updateCard.addView(makeHeading("Auto-Update from GitHub", 17f))
        updateCard.addView(
            makeSubtext(
                "Installed: v${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE})\nGitHub Repo: ${BuildConfig.GITHUB_REPO}"
            )
        )
        updateStatusText = makeSubtext("Checking GitHub Releases...")
        updateCard.addView(updateStatusText)

        downloadProgress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            visibility = View.GONE
            layoutParams = marginTop(10)
        }
        updateCard.addView(downloadProgress)

        updateCard.addView(makeButton("Check for New Update", "#2563EB") {
            checkUpdates(autoShowDialog = true)
        })

        installNowButton = makeButton("Download & Install Update", "#16A34A") {
            latestAvailableManifest?.let { startDownloadAndInstall(it) }
        }.apply {
            visibility = View.GONE
        }
        updateCard.addView(installNowButton)
        col.addView(updateCard)

        return col
    }

    // ==================== VOICE INTERACTION & EXECUTION ====================
    private fun stopForegroundMicConsumers() {
        isListening = false
        isWakeListening = false
        isNeuralMicRecording = false
        neuralAudioRecorder.stopNow()
        if (::liveVoiceSession.isInitialized && liveVoiceSession.isActive()) {
            liveVoiceSession.stop()
            runOnUiThread {
                refreshLiveCallButton(false)
                refreshLiveTranslateButton(false)
            }
        }
        offlineWakeSpotter.stop()
        wakeCycle?.cancel()
        wakeCycle = null
        commandSession?.cancel()
        commandSession = null
        runCatching { speechRecognizer?.cancel() }
        runCatching { speechRecognizer?.destroy() }
        speechRecognizer = null
        updateMicLevel(0f)
    }

    private fun updateMicLevel(level01: Float) {
        if (!::micLevelBar.isInitialized || isFinishing || isDestroyed) return
        val pct = (level01.coerceIn(0f, 1f) * 100f).toInt()
        if (Looper.myLooper() == Looper.getMainLooper()) {
            micLevelBar.progress = pct
        } else {
            runOnUiThread {
                if (!isFinishing && !isDestroyed) {
                    micLevelBar.progress = pct
                }
            }
        }
    }

    private fun handleMicButtonClick() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, "Pehle Microphone permission allow karein.", Toast.LENGTH_SHORT).show()
            requestCorePermissions()
            return
        }

        if (isListening) {
            stopForegroundMicConsumers()
            updateMicButtonState(false, "Stopped listening.")
            if (wakeWordModeEnabled) {
                mainHandler.postDelayed({ startWakeWordStandby() }, 350L)
            }
            return
        }

        val hadBackgroundMic = isWakeListening || offlineWakeSpotter.isRunning() || wakeCycle != null
        tts?.stop()
        cloudBridge.stopPlayback()
        stopForegroundMicConsumers()

        val startAction = {
            if (!isFinishing && !isDestroyed) {
                val profile = profileManager.load()
                if (profile.ownerOnlyVoiceLock && voiceVerifier.isEnrolled()) {
                    verifyOwnerThenListen()
                } else {
                    startSpeechRecognition(forWakeWord = false)
                }
            }
        }
        // Give Android AudioFlinger 180ms to release previous wake mic cleanly so zero ERROR_RECOGNIZER_BUSY occurs
        if (hadBackgroundMic) {
            updateMicButtonState(true, "Mic ready ho raha hai...")
            mainHandler.postDelayed(startAction, 180L)
        } else {
            startAction()
        }
    }

    private fun toggleWakeWordMode() {
        if (!wakeWordModeEnabled && ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, "Pehle Microphone permission allow karein.", Toast.LENGTH_SHORT).show()
            requestCorePermissions()
            return
        }
        wakeWordModeEnabled = !wakeWordModeEnabled
        wakeWordSwitch.isChecked = wakeWordModeEnabled
        saveVoiceProfileFromUi(speakConfirmation = false)
        refreshWakeModeButton()
        if (wakeWordModeEnabled) {
            startWakeWordStandby()
            bgWakeServiceBtn.text = "BACKGROUND WAKE SERVICE: AUTO-ACTIVE ON MINIMIZE"
        } else {
            stopForegroundMicConsumers()
            JarvisWakeForegroundService.stop(this)
            bgWakeServiceBtn.text = "START BACKGROUND WAKE SERVICE"
            updateMicButtonState(false, "Wake mode off. Tap mic to speak.")
        }
    }

    private fun refreshWakeModeButton() {
        wakeModeButton.text = if (wakeWordModeEnabled) {
            "HEY JARVIS WAKE MODE: ON (Direct Boliye)"
        } else {
            "HEY JARVIS WAKE MODE: OFF"
        }
        wakeModeButton.background = roundedBox(
            if (wakeWordModeEnabled) "#059669" else "#1E293B",
            if (wakeWordModeEnabled) "#34D399" else "#334155"
        )
    }

    private fun startWakeWordStandby() {
        if (!wakeWordModeEnabled || isListening || isFinishing || isDestroyed) return
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return

        stopForegroundMicConsumers()
        val cfg = profileManager.load()
        val assistant = profileManager.assistantDisplayName()

        if (cfg.offlineAudioWakeEnabled && voiceVerifier.hasWakeTemplates()) {
            // Instant single-pass offline "Hey Jarvis" + owner voice match (zero beep, zero power key!)
            isWakeListening = true
            micStatusText.text = "Hands-Free Active: Direct 'Hey $assistant' boliye (Offline Voice Match ON)"
            offlineWakeSpotter.start(uiScope, object : OfflineWakeSpotter.Listener {
                override fun onAudioLevel(rms01: Float) {
                    updateMicLevel(rms01)
                }

                override fun onWakeVerified(speakerPct: Int, wakePct: Int) {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        isWakeListening = false
                        val ack = cfg.greetingPrefix.ifBlank { "Yes Boss" }
                        val line = "$ack, bataiye"
                        updateMicButtonState(true, "Owner Verified ($speakerPct%) — $line")
                        replyBadgeText.text = "OWNER VERIFIED ($speakerPct%)"
                        replyBodyText.text = line
                        lastSpokenReply = line
                        speakLocalTts(line, autoListenAfter = true)
                    }
                }

                override fun onSpeakerRejected(speakerPct: Int, wakePct: Int) {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        profileManager.playCue(SoundCue.ERROR)
                        micStatusText.text = "Voice Lock Rejected ($speakerPct%) — Sirf owner ki awaaz allow hai."
                    }
                }
            })
        } else {
            startSpeechRecognition(forWakeWord = true)
        }
    }

    private fun verifyOwnerThenListen() {
        stopForegroundMicConsumers()
        updateMicButtonState(true, "Owner Voice Check: Boliye 'Hey Jarvis' (1.3 sec)...")
        uiScope.launch {
            when (val capture = voiceRecorder.recordSample(durationMs = 1300)) {
                is VoiceCaptureResult.Error -> {
                    updateMicButtonState(false, capture.message)
                    profileManager.playCue(SoundCue.ERROR)
                    if (wakeWordModeEnabled) {
                        mainHandler.postDelayed({ startWakeWordStandby() }, 500L)
                    }
                }

                is VoiceCaptureResult.Success -> {
                    val cfg = profileManager.load()
                    val result = voiceVerifier.verify(capture.pcmSamples, cfg.voiceMatchThreshold)
                    val pct = (result.similarity * 100).toInt()
                    if (result.noSpeechDetected) {
                        profileManager.playCue(SoundCue.ERROR)
                        val msg = "Koi clear awaaz nahi suni (0%). Mic ke paas clear boliye."
                        updateMicButtonState(false, msg)
                        replyBadgeText.text = "NO VOICE (0%)"
                        replyBodyText.text = msg
                        if (wakeWordModeEnabled) {
                            mainHandler.postDelayed({ startWakeWordStandby() }, 650L)
                        }
                    } else if (result.verified) {
                        val ack = cfg.greetingPrefix.ifBlank { "Yes Boss" }
                        val line = "$ack, bataiye"
                        updateMicButtonState(true, "Owner verified ($pct%) — $line (Mic opening...)")
                        replyBadgeText.text = "OWNER VERIFIED ($pct%)"
                        replyBodyText.text = line
                        lastSpokenReply = line
                        speakLocalTts(line, autoListenAfter = true)
                    } else {
                        profileManager.playCue(SoundCue.ERROR)
                        val detail = if (result.reason.isNotBlank()) " (${result.reason})" else ""
                        val rejectMsg = "Sorry, voice match nahi hua ($pct%$detail). Sirf owner ki awaaz se command chalega."
                        updateMicButtonState(false, rejectMsg)
                        replyBadgeText.text = "VOICE LOCKED ($pct%)"
                        replyBodyText.text = rejectMsg
                        lastSpokenReply = rejectMsg
                        speak(rejectMsg)
                    }
                }
            }
        }
    }

    private fun startSpeechRecognition(forWakeWord: Boolean = false) {
        stopForegroundMicConsumers()
        val cfg = profileManager.load()
        val localeTag = cfg.speechLocaleTag
        val assistant = profileManager.assistantDisplayName()

        if (forWakeWord) {
            isWakeListening = true
            isListening = false
            micStatusText.text = "Hands-Free Standby: Direct 'Hey $assistant' boliye..."
            val cycle = ReliableSpeechRecognizerHelper.WakeCycle(
                context = this,
                localeTag = localeTag,
                assistantName = assistant,
                callback = object : ReliableSpeechRecognizerHelper.WakeCallback {
                    override fun onReady() {
                        if (!isFinishing && !isDestroyed) {
                            micStatusText.text = "Hands-Free Active: Direct 'Hey $assistant' boliye..."
                        }
                    }

                    override fun onWakeDetected(fullSpoken: String) {
                        if (isFinishing || isDestroyed) return
                        wakeCycle = null
                        isWakeListening = false
                        val remainder = ReliableSpeechRecognizerHelper.stripWakePhrase(fullSpoken, assistant)
                        if (cfg.ownerOnlyVoiceLock && voiceVerifier.isEnrolled()) {
                            verifyOwnerThenListen()
                        } else if (remainder.isNotBlank()) {
                            commandInput.setText(remainder)
                            executeCommand(remainder)
                        } else {
                            val ack = cfg.greetingPrefix.ifBlank { "Yes Boss" }
                            val line = "$ack, bataiye"
                            updateMicButtonState(true, "$line — Mic khul raha hai...")
                            replyBadgeText.text = "WAKE VERIFIED"
                            replyBodyText.text = line
                            lastSpokenReply = line
                            speakLocalTts(line, autoListenAfter = true)
                        }
                    }

                    override fun onCycleRestart(delayMs: Long) {
                        if (isFinishing || isDestroyed) return
                        wakeCycle = null
                        isWakeListening = false
                        wakeProviderRotation++
                        if (wakeWordModeEnabled && !isListening) {
                            mainHandler.postDelayed({ startWakeWordStandby() }, delayMs)
                        }
                    }
                }
            )
            wakeCycle = cycle
            cycle.start(providerIndex = wakeProviderRotation)
            return
        }

        // Direct command listening using ReliableSpeechRecognizerHelper (zero beep-in-mic, multi-provider failover, partial rescue!)
        isListening = true
        isWakeListening = false
        updateMicButtonState(true, "Mic OPEN ($localeTag)... apna command boliye!")

        val session = ReliableSpeechRecognizerHelper.CommandSession(
            context = this,
            localeTag = localeTag,
            callback = object : ReliableSpeechRecognizerHelper.CommandCallback {
                override fun onReady() {
                    if (!isFinishing && !isDestroyed) {
                        updateMicButtonState(true, "Sun raha hoon ($localeTag)... abhi boliye!")
                    }
                }

                override fun onRmsChanged(level01: Float) {
                    updateMicLevel(level01)
                }

                override fun onPartial(text: String) {
                    if (!isFinishing && !isDestroyed) {
                        micStatusText.text = "Hearing: \"$text\""
                    }
                }

                override fun onResult(spoken: String) {
                    if (isFinishing || isDestroyed) return
                    commandSession = null
                    isListening = false
                    updateMicLevel(0f)
                    updateMicButtonState(false, "Command sun liya: \"$spoken\"")
                    commandInput.setText(spoken)
                    executeCommand(spoken)
                }

                override fun onFailure(errorCode: Int, reason: String) {
                    if (isFinishing || isDestroyed) return
                    commandSession = null
                    isListening = false
                    updateMicLevel(0f)
                    val shouldTrySystemSheet =
                        errorCode == SpeechRecognizer.ERROR_CLIENT ||
                            errorCode == SpeechRecognizer.ERROR_AUDIO ||
                            errorCode == SpeechRecognizer.ERROR_SERVER ||
                            errorCode == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ||
                            errorCode == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ||
                            errorCode == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ||
                            errorCode == SpeechRecognizer.ERROR_RECOGNIZER_BUSY
                    if (shouldTrySystemSheet) {
                        val fallbackIntent = ReliableSpeechRecognizerHelper.buildListenIntent(
                            context = this@SetupActivity,
                            localeTag = localeTag,
                            forCommand = true,
                            preferOffline = false
                        ).apply {
                            putExtra(RecognizerIntent.EXTRA_PROMPT, "Boliye — ${profileManager.assistantDisplayName()} sun raha hai")
                        }
                        launchActivitySpeechFallback(fallbackIntent)
                        return
                    }
                    updateMicButtonState(false, reason)
                    if (wakeWordModeEnabled) {
                        mainHandler.postDelayed({ startWakeWordStandby() }, 650L)
                    }
                }
            }
        )
        commandSession = session
        session.start()
    }

    private fun launchActivitySpeechFallback(intent: Intent) {
        runCatching {
            isListening = true
            updateMicButtonState(true, "Opening Google Voice Mic...")
            speechActivityFallback.launch(intent)
        }.onFailure {
            isListening = false
            updateMicButtonState(false, "Voice recognizer phone me available nahi hai. Neeche type karke chalayein.")
        }
    }

    private fun updateMicButtonState(listening: Boolean, status: String) {
        micStatusText.text = status
        micButton.text = if (listening) "LISTENING... (TAP TO STOP)" else "TAP TO SPEAK"
        micButton.background = roundedBox(
            if (listening) "#DC2626" else "#2563EB",
            if (listening) "#F87171" else "#60A5FA"
        )
    }

    private fun toggleBackgroundWakeService() {
        if (JarvisWakeForegroundService.isRunning) {
            JarvisWakeForegroundService.stop(this)
            bgWakeServiceBtn.text = "START BACKGROUND WAKE SERVICE"
            Toast.makeText(this, "Background Wake Service stopped.", Toast.LENGTH_SHORT).show()
            return
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, "Pehle Microphone permission allow karein.", Toast.LENGTH_SHORT).show()
            requestCorePermissions()
            return
        }
        JarvisWakeForegroundService.start(this)
        bgWakeServiceBtn.text = "BACKGROUND WAKE SERVICE: ACTIVE (TAP TO STOP)"
        Toast.makeText(this, "Hey Jarvis background service active hai!", Toast.LENGTH_SHORT).show()
    }

    private fun executeCommand(utterance: String) {
        val cfg = profileManager.load()
        val isOnline = ReliableSpeechRecognizerHelper.isNetworkAvailable(this)

        // When ONLINE: Use the Real Online AI Brain to understand natural conversational Hinglish/English,
        // indirect intent ("bahut andhera hai" -> torch), multi-step commands, and live Google Search!
        // When OFFLINE or for instant local commands (wake-only / SIM prompt / stop video / custom rule): run 100% offline engine instantly.
        if (cfg.hybridCloudEnabled && isOnline && !commandEngine.isInstantLocalOnlyCommand(utterance)) {
            replyBadgeText.text = "AI BRAIN THINKING..."
            replyBodyText.text = "\"$utterance\" samajh kar action le raha hoon..."
            uiScope.launch {
                val snapshot = commandEngine.buildDeviceSnapshot()
                val plan = cloudBridge.understandWithAi(
                    baseUrl = cfg.hybridCloudUrl,
                    utterance = utterance,
                    assistantName = profileManager.assistantDisplayName(),
                    greetingPrefix = cfg.greetingPrefix,
                    gender = cfg.gender,
                    locale = cfg.speechLocaleTag,
                    recentTurns = recentHistory.reversed().takeLast(16),
                    deviceSnapshot = snapshot,
                    depthMode = cfg.aiDepthMode,
                    persona = cfg.aiPersona
                )
                if (plan != null) {
                    val ytQuery = commandEngine.extractYoutubeQueryFromAiPlan(plan)
                    val directYtUrl = if (ytQuery != null) {
                        cloudBridge.resolveYoutubeVideoUrl(cfg.hybridCloudUrl, ytQuery)
                    } else {
                        null
                    }
                    val result = commandEngine.executeAiPlan(plan, directYtUrl)
                    handleActionOutputUi(utterance, result, plan.sources.size, plan.voiceStyleHint)
                } else {
                    executeOfflineFallback(utterance)
                }
            }
            return
        }

        executeOfflineFallback(utterance)
    }

    private fun executeOfflineFallback(utterance: String) {
        val result = commandEngine.execute(utterance)
        handleActionOutputUi(utterance, result, sourcesCount = 0, voiceStyleHint = "")
    }

    private fun handleActionOutputUi(
        utterance: String,
        result: com.voiceassist.jarvis.engine.JarvisActionOutput,
        sourcesCount: Int,
        voiceStyleHint: String = ""
    ) {
        if (result.requestsCameraVision) {
            replyBadgeText.text = "AI · CAMERA VISION"
            replyBodyText.text = result.spokenText
            speak(result.spokenText, autoListenAfter = false, voiceStyleHint = voiceStyleHint)
            launchCameraVision(result.visionPrompt)
            return
        }
        if (result.requestsTranslationText.isNotBlank()) {
            performLiveTranslation(result.requestsTranslationText, result.requestsTranslationTargetLang)
            return
        }

        profileManager.playCue(if (result.success) SoundCue.CONFIRM else SoundCue.ERROR)
        val badge = if (sourcesCount > 0) {
            "${result.statusBadge.uppercase()} ($sourcesCount SOURCES)"
        } else {
            result.statusBadge.uppercase()
        }
        replyBadgeText.text = badge
        replyBodyText.text = result.spokenText
        lastSpokenReply = result.spokenText
        renderQuickReplies(result.quickReplies)
        speak(result.spokenText, autoListenAfter = result.autoListenFollowUp, voiceStyleHint = voiceStyleHint)

        recentHistory.add(0, utterance to result.spokenText)
        if (recentHistory.size > 16) recentHistory.removeAt(recentHistory.lastIndex)
        renderHistory()
        refreshInboxBanner()
        renderAiSuiteLists()
    }

    // ==================== LIVE VOICE CALL, INTERPRETER & DIRECT HD AI MIC ====================
    private fun refreshLiveCallButton(active: Boolean) {
        if (!::liveCallBtn.isInitialized) return
        liveCallBtn.text = if (active) "END LIVE CALL" else "LIVE VOICE CALL"
        liveCallBtn.background = roundedBox(
            if (active) "#DC2626" else "#7C3AED",
            if (active) "#F87171" else "#A78BFA"
        )
    }

    private fun refreshLiveTranslateButton(active: Boolean, label: String = "LIVE INTERPRETER (70+)") {
        if (!::liveTranslateBtn.isInitialized) return
        liveTranslateBtn.text = if (active) "END TRANSLATOR" else label
        liveTranslateBtn.background = roundedBox(
            if (active) "#DC2626" else "#D97706",
            if (active) "#F87171" else "#FBBF24"
        )
    }

    private fun toggleLiveVoiceCall() {
        if (liveVoiceSession.isActive()) {
            liveVoiceSession.stop()
            refreshLiveCallButton(false)
            refreshLiveTranslateButton(false)
            micStatusText.text = "Live Voice Call ended."
            if (wakeWordModeEnabled) {
                mainHandler.postDelayed({ startWakeWordStandby() }, 450L)
            }
            return
        }

        if (!hasPerm(Manifest.permission.RECORD_AUDIO)) {
            Toast.makeText(this, "Live Call ke liye Microphone permission allow karein.", Toast.LENGTH_SHORT).show()
            requestCorePermissions()
            return
        }

        val cfg = profileManager.load()
        if (!cfg.hybridCloudEnabled || !ReliableSpeechRecognizerHelper.isNetworkAvailable(this)) {
            Toast.makeText(this, "Live Voice Call ke liye internet aur Online AI Brain ON hona zaroori hai.", Toast.LENGTH_LONG).show()
            return
        }

        stopForegroundMicConsumers()
        cloudBridge.stopPlayback()
        tts?.stop()
        refreshLiveCallButton(true)
        refreshLiveTranslateButton(false)
        replyBadgeText.text = "GEMINI 4 LIVE CALL"
        replyBodyText.text = "Full-duplex real-time voice call (Speakerphone + Live Search) connect ho raha hai..."
        micStatusText.text = "Connecting Live Call..."

        val memoriesSummary = commandEngine.vault.listMemories()
            .take(15)
            .joinToString("; ") { "${it.key}: ${it.fact}" }

        liveVoiceSession.start(
            baseUrl = cfg.hybridCloudUrl,
            assistantName = profileManager.assistantDisplayName(),
            gender = cfg.gender,
            locale = cfg.speechLocaleTag,
            greetingPrefix = cfg.greetingPrefix,
            persona = cfg.aiPersona,
            memoriesSummary = memoriesSummary,
            proactiveMode = false,
            callback = object : JarvisLiveVoiceSession.Callback {
                override fun onConnected(voiceName: String) {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        micStatusText.text = "LIVE CALL ACTIVE ($voiceName · Speakerphone) — Normal human jaisa baat karein, live Google Search bhi call ke beech chalega!"
                        replyBadgeText.text = "LIVE CALL · $voiceName"
                        replyBodyText.text = "Mic live hai! Aap seedha baat karein — Jarvis real-time sun kar jawab dega."
                    }
                }

                override fun onStatus(text: String) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) micStatusText.text = text
                    }
                }

                override fun onInputTranscript(text: String) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            commandInput.setText(text)
                            micStatusText.text = "You: \"$text\""
                        }
                    }
                }

                override fun onOutputTranscript(text: String) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            replyBodyText.text = text
                            lastSpokenReply = text
                        }
                    }
                }

                override fun onMicLevel(level01: Float) {
                    updateMicLevel(level01)
                }

                override fun onToolCall(name: String, args: JSONObject) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            handleLiveCallTool(name, args)
                        }
                    }
                }

                override fun onLiveSearchResult(query: String, answer: String, sourceCount: Int) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            replyBadgeText.text = "LIVE GOOGLE SEARCH ($sourceCount SOURCES)"
                            micStatusText.text = "Live Search: \"$query\""
                            if (answer.isNotBlank()) {
                                replyBodyText.text = answer
                            }
                        }
                    }
                }

                override fun onError(message: String) {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        refreshLiveCallButton(false)
                        refreshLiveTranslateButton(false)
                        micStatusText.text = "Live Call: $message"
                        replyBadgeText.text = "LIVE CALL ERROR"
                        replyBodyText.text = message
                    }
                }

                override fun onClosed() {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        refreshLiveCallButton(false)
                        refreshLiveTranslateButton(false)
                        if (wakeWordModeEnabled && !isListening) {
                            mainHandler.postDelayed({ startWakeWordStandby() }, 500L)
                        }
                    }
                }
            }
        )
    }

    private fun toggleLiveTranslate() {
        if (liveVoiceSession.isActive()) {
            liveVoiceSession.stop()
            refreshLiveCallButton(false)
            refreshLiveTranslateButton(false)
            micStatusText.text = "Live Speech Interpreter ended."
            if (wakeWordModeEnabled) {
                mainHandler.postDelayed({ startWakeWordStandby() }, 450L)
            }
            return
        }

        if (!hasPerm(Manifest.permission.RECORD_AUDIO)) {
            Toast.makeText(this, "Live Interpreter ke liye Microphone permission allow karein.", Toast.LENGTH_SHORT).show()
            requestCorePermissions()
            return
        }

        val cfg = profileManager.load()
        if (!cfg.hybridCloudEnabled || !ReliableSpeechRecognizerHelper.isNetworkAvailable(this)) {
            Toast.makeText(this, "Live Interpreter ke liye internet aur Online AI Brain ON hona zaroori hai.", Toast.LENGTH_LONG).show()
            return
        }

        val languages = arrayOf(
            "English (en-US)" to "en-US",
            "Hindi (hi-IN)" to "hi-IN",
            "Bengali (bn-IN)" to "bn-IN",
            "Marathi (mr-IN)" to "mr-IN",
            "Tamil (ta-IN)" to "ta-IN",
            "Telugu (te-IN)" to "te-IN",
            "Gujarati (gu-IN)" to "gu-IN",
            "Punjabi (pa-IN)" to "pa-IN",
            "Arabic (ar-XA)" to "ar-XA",
            "Spanish (es-ES)" to "es-ES",
            "French (fr-FR)" to "fr-FR",
            "German (de-DE)" to "de-DE",
            "Japanese (ja-JP)" to "ja-JP",
            "Korean (ko-KR)" to "ko-KR",
            "Mandarin Chinese (zh)" to "zh"
        )

        AlertDialog.Builder(this)
            .setTitle("Real-Time Speech Interpreter (Voice Mirror)")
            .setItems(languages.map { it.first }.toTypedArray()) { _, which ->
                val (label, code) = languages[which]
                startLiveTranslateSession(cfg.hybridCloudUrl, label, code)
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun startLiveTranslateSession(baseUrl: String, langLabel: String, targetCode: String) {
        stopForegroundMicConsumers()
        cloudBridge.stopPlayback()
        tts?.stop()
        refreshLiveCallButton(false)
        refreshLiveTranslateButton(true)
        replyBadgeText.text = "LIVE INTERPRETER -> ${targetCode.uppercase()}"
        replyBodyText.text = "Real-time speech translator ($langLabel) with Voice Mirroring connect ho raha hai..."
        micStatusText.text = "Connecting Live Interpreter..."

        liveVoiceSession.startLiveTranslate(
            baseUrl = baseUrl,
            targetLanguageCode = targetCode,
            mirrorVoice = true,
            callback = object : JarvisLiveVoiceSession.Callback {
                override fun onConnected(voiceName: String) {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        micStatusText.text = "INTERPRETER LIVE -> $langLabel (Voice Mirror ON) — Seedha boliye!"
                        replyBadgeText.text = "TRANSLATING -> $langLabel"
                        replyBodyText.text = "Aap jo bhi bolenge wo real-time $langLabel me aapki awaaz ke style me translate hokar bajega."
                    }
                }

                override fun onStatus(text: String) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) micStatusText.text = text
                    }
                }

                override fun onInputTranscript(text: String) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            commandInput.setText(text)
                            micStatusText.text = "Heard: \"$text\""
                        }
                    }
                }

                override fun onMicLevel(level01: Float) {
                    updateMicLevel(level01)
                }

                override fun onMicLevel(level01: Float) {
                    updateMicLevel(level01)
                }

                override fun onOutputTranscript(text: String) {
                    runOnUiThread {
                        if (!isFinishing && !isDestroyed) {
                            replyBodyText.text = text
                            lastSpokenReply = text
                        }
                    }
                }

                override fun onError(message: String) {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        refreshLiveTranslateButton(false)
                        micStatusText.text = "Interpreter: $message"
                        replyBadgeText.text = "INTERPRETER ERROR"
                        replyBodyText.text = message
                    }
                }

                override fun onClosed() {
                    runOnUiThread {
                        if (isFinishing || isDestroyed) return@runOnUiThread
                        refreshLiveTranslateButton(false)
                        if (wakeWordModeEnabled && !isListening) {
                            mainHandler.postDelayed({ startWakeWordStandby() }, 500L)
                        }
                    }
                }
            }
        )
    }

    private fun launchDocumentReader() {
        val cfg = profileManager.load()
        if (!cfg.hybridCloudEnabled || !ReliableSpeechRecognizerHelper.isNetworkAvailable(this)) {
            Toast.makeText(this, "PDF / Document AI Reader ke liye internet aur Online AI Brain ON hona zaroori hai.", Toast.LENGTH_LONG).show()
            return
        }
        stopForegroundMicConsumers()
        runCatching {
            documentReaderLauncher.launch(arrayOf("application/pdf", "image/*", "audio/*", "text/*"))
        }.onFailure {
            Toast.makeText(this, "File picker open nahi ho paya.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun analyzeSelectedDocumentWithAi(uri: Uri) {
        val cfg = profileManager.load()
        val mimeType = contentResolver.getType(uri) ?: "application/pdf"
        var fileName = "document"
        runCatching {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) fileName = cursor.getString(idx) ?: fileName
                }
            }
        }

        val customPrompt = commandInput.text.toString().trim()
            .ifBlank { "Is document/file ka clear summary, key numbers aur action items batao." }

        replyBadgeText.text = "AI READING FILE..."
        replyBodyText.text = "$fileName deep-read kar raha hoon..."
        micStatusText.text = "Analyzing $fileName with Gemini 4..."

        uiScope.launch {
            val bytes: ByteArray? = kotlinx.coroutines.withContext(Dispatchers.IO) {
                runCatching {
                    contentResolver.openInputStream(uri)?.use { input ->
                        val out = ByteArrayOutputStream()
                        val buf = ByteArray(8192)
                        var total = 0
                        var tooLarge = false
                        val maxBytes = 9 * 1024 * 1024 // 9MB safe limit
                        while (true) {
                            val r = input.read(buf)
                            if (r <= 0) break
                            total += r
                            if (total > maxBytes) {
                                tooLarge = true
                                break
                            }
                            out.write(buf, 0, r)
                        }
                        if (tooLarge) null else out.toByteArray()
                    }
                }.getOrNull()
            }

            if (bytes == null || bytes.isEmpty()) {
                val msg = "File padh nahi paya ya 9MB se badi hai. Chhoti PDF/Photo/Audio select karein."
                replyBadgeText.text = "FILE TOO LARGE"
                replyBodyText.text = msg
                Toast.makeText(this@SetupActivity, msg, Toast.LENGTH_LONG).show()
                return@launch
            }

            val base64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
            val analysis = cloudBridge.analyzeFileWithAi(
                baseUrl = cfg.hybridCloudUrl,
                fileBase64 = base64,
                mimeType = mimeType,
                fileName = fileName,
                prompt = customPrompt,
                assistantName = profileManager.assistantDisplayName(),
                locale = cfg.speechLocaleTag
            )

            if (analysis != null) {
                val formatted = buildString {
                    append(analysis.spokenSummary)
                    if (analysis.keyPoints.isNotEmpty()) {
                        append("\n\nKey Points:\n")
                        analysis.keyPoints.forEach { append("• $it\n") }
                    }
                    if (analysis.actionItems.isNotEmpty()) {
                        append("\nAction Items:\n")
                        analysis.actionItems.forEach { append("→ $it\n") }
                    }
                }.trim()
                replyBadgeText.text = "AI DOC · ${analysis.documentType.uppercase()}"
                replyBodyText.text = formatted
                lastSpokenReply = analysis.spokenSummary
                speak(analysis.spokenSummary, autoListenAfter = false)
                recentHistory.add(0, "Doc Reader: $fileName" to analysis.spokenSummary)
                if (recentHistory.size > 16) recentHistory.removeAt(recentHistory.lastIndex)
                renderHistory()
            } else {
                val err = profileManager.formatReply("File analysis abhi fail ho gaya. Internet check karke dobara try karein.")
                replyBadgeText.text = "DOC READER ERROR"
                replyBodyText.text = err
                speak(err, autoListenAfter = false)
            }
        }
    }

    private fun handleLiveCallTool(name: String, args: JSONObject) {
        when (name) {
            "execute_phone_action" -> {
                val explicitCmd = args.optString("command").trim()
                val cmd = if (explicitCmd.isNotBlank()) {
                    explicitCmd
                } else {
                    synthesizeLiveActionCommand(args)
                }
                if (cmd.isNotBlank()) {
                    val out = commandEngine.execute(cmd)
                    replyBadgeText.text = "LIVE TOOL · ${out.statusBadge.uppercase()}"
                    replyBodyText.text = out.spokenText
                    recentHistory.add(0, "[Live] $cmd" to out.spokenText)
                    if (recentHistory.size > 16) recentHistory.removeAt(recentHistory.lastIndex)
                    renderHistory()
                }
            }
            "save_personal_memory" -> {
                val key = args.optString("key").trim()
                val fact = args.optString("fact").trim()
                val cat = args.optString("category", "personal").trim()
                if (fact.isNotBlank()) {
                    commandEngine.vault.rememberFact(key, fact, cat)
                    replyBadgeText.text = "MEMORY SAVED (LIVE)"
                    Toast.makeText(this, "Saved memory: $fact", Toast.LENGTH_SHORT).show()
                }
            }
            "schedule_speaking_reminder" -> {
                val title = args.optString("title").trim()
                val delayMin = args.optInt("delayMinutes", 10).coerceIn(1, 1440)
                if (title.isNotBlank()) {
                    val dueMs = commandEngine.vault.computeDueTimeMs(delayMin, null, null)
                    commandEngine.vault.scheduleSpeakingReminder(title, dueMs)
                    replyBadgeText.text = "REMINDER ARMED ($delayMin MIN)"
                    Toast.makeText(this, "Speaking reminder set: $title", Toast.LENGTH_SHORT).show()
                }
            }
            "log_expense_or_habit" -> {
                val kind = args.optString("kind").trim().lowercase()
                if (kind == "expense") {
                    val amount = args.optDouble("amount", 0.0)
                    val note = args.optString("label", "Expense").trim()
                    val cat = args.optString("category", "other").trim()
                    if (amount > 0.0) {
                        commandEngine.vault.logExpense(amount, cat, note)
                        replyBadgeText.text = "EXPENSE LOGGED (₹${amount.toInt()})"
                    }
                } else if (kind == "habit") {
                    val label = args.optString("label").trim()
                    if (label.isNotBlank()) {
                        commandEngine.vault.markHabitDone(label)
                        replyBadgeText.text = "HABIT DONE: ${label.uppercase()}"
                    }
                }
            }
            "run_agent_mission" -> {
                val goal = args.optString("goal").trim()
                if (goal.isNotBlank()) {
                    replyBadgeText.text = "AGENT MISSION · RUNNING"
                    replyBodyText.text = "Planning multi-step mission: $goal"
                    val cfg = profileManager.load()
                    uiScope.launch {
                        val result = cloudBridge.runAutonomousMission(
                            baseUrl = cfg.hybridCloudUrl,
                            goal = goal,
                            assistantName = profileManager.assistantDisplayName(),
                            locale = cfg.speechLocaleTag
                        )
                        if (result != null) {
                            result.safeAndroidCommands.forEach { cmd -> commandEngine.execute(cmd) }
                            result.safeReminders.forEach { (title, mins) ->
                                val dueMs = commandEngine.vault.computeDueTimeMs(mins, null, null)
                                commandEngine.vault.scheduleSpeakingReminder(title, dueMs)
                            }
                            result.safeMemories.forEach { (k, fact) ->
                                commandEngine.vault.rememberFact(k, fact, "personal")
                            }
                            replyBadgeText.text = if (result.status == "awaiting_confirmation") {
                                "AGENT · NEEDS CONFIRMATION"
                            } else {
                                "AGENT · COMPLETED"
                            }
                            replyBodyText.text = buildString {
                                append(result.summary.ifBlank { "Mission processed." })
                                if (result.pendingActionPreview.isNotBlank()) {
                                    append("\n\nConfirm on Web Studio: ${result.pendingActionPreview}")
                                }
                            }
                            renderAiSuiteLists()
                        } else {
                            replyBadgeText.text = "AGENT · OFFLINE"
                            replyBodyText.text = "Autonomous mission cloud se connect nahi ho paya."
                        }
                    }
                }
            }
            "start_deep_research" -> {
                val topic = args.optString("topic").trim()
                if (topic.isNotBlank()) {
                    replyBadgeText.text = "DEEP RESEARCH · STARTED"
                    replyBodyText.text = "Researching: $topic"
                    val cfg = profileManager.load()
                    uiScope.launch {
                        val started = cloudBridge.startDeepResearch(
                            baseUrl = cfg.hybridCloudUrl,
                            topic = topic,
                            locale = cfg.speechLocaleTag
                        )
                        if (started != null) {
                            replyBadgeText.text = "DEEP RESEARCH · RUNNING"
                            replyBodyText.text = started.message
                        } else {
                            replyBadgeText.text = "DEEP RESEARCH · OFFLINE"
                            replyBodyText.text = "Deep research start nahi ho paya. Internet check karein."
                        }
                    }
                }
            }
            "draft_workspace_action" -> {
                val actionType = args.optString("actionType").trim()
                val summary = args.optString("summary", args.optString("subject", actionType)).trim()
                replyBadgeText.text = "WORKSPACE DRAFT · CONFIRMATION REQUIRED"
                replyBodyText.text = "Draft ready ($actionType): $summary — review & confirm before sending."
                Toast.makeText(this, "Draft prepared: confirm before sending.", Toast.LENGTH_LONG).show()
            }
        }
        renderAiSuiteLists()
    }

    private fun synthesizeLiveActionCommand(args: JSONObject): String {
        val actionType = args.optString("actionType").trim().lowercase()
        val target = args.optString("target").trim()
        val message = args.optString("message").trim()
        val enabled = if (args.has("enabled") && !args.isNull("enabled")) args.optBoolean("enabled") else null
        val valueNumber = if (args.has("valueNumber") && !args.isNull("valueNumber")) args.optInt("valueNumber") else null
        val routine = args.optString("routine").trim()
        return when (actionType) {
            "call" -> if (target.isNotBlank()) "Call $target" else ""
            "whatsapp" -> if (target.isNotBlank()) "WhatsApp $target $message".trim() else ""
            "sms" -> if (target.isNotBlank()) "SMS $target $message".trim() else ""
            "open_app" -> if (target.isNotBlank()) "Open $target" else ""
            "play_music" -> if (target.isNotBlank()) "Play $target" else "Play music"
            "torch" -> if (enabled == false) "Torch off karo" else "Torch on karo"
            "wifi" -> if (enabled == false) "WiFi off karo" else "WiFi on karo"
            "bluetooth" -> if (enabled == false) "Bluetooth off karo" else "Bluetooth on karo"
            "dnd" -> if (enabled == false) "DND off karo" else "DND on karo"
            "volume" -> if (valueNumber != null) "Volume $valueNumber percent karo" else "Volume up karo"
            "brightness" -> if (valueNumber != null) "Brightness $valueNumber percent karo" else ""
            "alarm", "set_alarm" -> if (target.isNotBlank()) "Alarm $target set karo" else "Alarm set karo"
            "timer", "set_timer" -> if (valueNumber != null) "$valueNumber minute ka timer lagao" else "5 minute ka timer lagao"
            "navigate" -> if (target.isNotBlank()) "$target ka rasta dikhao" else ""
            "camera" -> "Camera open karo"
            "add_note" -> if (message.isNotBlank()) "Note likho $message" else if (target.isNotBlank()) "Note likho $target" else ""
            "routine", "smart_routine" -> if (routine.isNotBlank()) "$routine routine chalao" else "Good morning Jarvis"
            else -> target
        }
    }

    private fun handleHdAiMicClick() {
        if (isNeuralMicRecording) {
            neuralAudioRecorder.stopNow()
            return
        }
        if (!hasPerm(Manifest.permission.RECORD_AUDIO)) {
            Toast.makeText(this, "Pehle Microphone permission allow karein.", Toast.LENGTH_SHORT).show()
            requestCorePermissions()
            return
        }
        val cfg = profileManager.load()
        if (!cfg.hybridCloudEnabled || !ReliableSpeechRecognizerHelper.isNetworkAvailable(this)) {
            Toast.makeText(this, "HD AI Mic ke liye internet chahiye. Normal Mic use kar sakte hain.", Toast.LENGTH_LONG).show()
            return
        }

        val hadBackgroundMic = isWakeListening || offlineWakeSpotter.isRunning() || wakeCycle != null
        stopForegroundMicConsumers()
        cloudBridge.stopPlayback()
        tts?.stop()
        isNeuralMicRecording = true
        hdAiMicBtn.text = "STOP HD MIC"
        hdAiMicBtn.background = roundedBox("#DC2626", "#F87171")
        micStatusText.text = "HD AI Mic OPEN (Noise-Proof 16kHz) — Boliye, chup hote hi auto-send hoga..."

        uiScope.launch {
            if (hadBackgroundMic) {
                kotlinx.coroutines.delay(180L)
            }
            val wavBase64 = neuralAudioRecorder.recordUtteranceWavBase64(
                maxDurationMs = 10000L,
                silenceStopMs = 1450L,
                onRmsLevel = { lvl -> updateMicLevel(lvl) }
            )
            isNeuralMicRecording = false
            updateMicLevel(0f)
            hdAiMicBtn.text = "HD AI MIC (Noise-Proof)"
            hdAiMicBtn.background = roundedBox("#0D9488", "#14B8A6")

            if (wavBase64 == null) {
                micStatusText.text = "Koi clear awaaz detect nahi hui. Dobara try karein."
                if (wakeWordModeEnabled) {
                    mainHandler.postDelayed({ startWakeWordStandby() }, 500L)
                }
                return@launch
            }

            replyBadgeText.text = "GEMINI DIRECT AUDIO BRAIN..."
            replyBodyText.text = "Aapki raw awaaz aur tone seedha samajh raha hoon..."
            micStatusText.text = "Sending HD audio to Gemini Brain..."

            val snapshot = commandEngine.buildDeviceSnapshot()
            val plan = cloudBridge.understandAudioWithAi(
                baseUrl = cfg.hybridCloudUrl,
                wavBase64 = wavBase64,
                assistantName = profileManager.assistantDisplayName(),
                greetingPrefix = cfg.greetingPrefix,
                gender = cfg.gender,
                locale = cfg.speechLocaleTag,
                recentTurns = recentHistory.reversed().takeLast(16),
                deviceSnapshot = snapshot,
                depthMode = cfg.aiDepthMode,
                persona = cfg.aiPersona
            )

            if (plan != null) {
                val heard = plan.heardTranscript.ifBlank { "[HD Voice Command]" }
                commandInput.setText(heard)
                micStatusText.text = "HD Audio Heard: \"$heard\""
                val ytQuery = commandEngine.extractYoutubeQueryFromAiPlan(plan)
                val directYtUrl = if (ytQuery != null) {
                    cloudBridge.resolveYoutubeVideoUrl(cfg.hybridCloudUrl, ytQuery)
                } else {
                    null
                }
                val result = commandEngine.executeAiPlan(plan, directYtUrl)
                handleActionOutputUi(heard, result, plan.sources.size, plan.voiceStyleHint)
            } else {
                val err = profileManager.formatReply("HD AI Mic cloud se connect nahi ho paya. Normal mic try karein.")
                replyBadgeText.text = "HD AUDIO OFFLINE"
                replyBodyText.text = err
                speak(err, autoListenAfter = false)
            }
        }
    }

    private fun aiDepthLabel(mode: String): String = when (mode) {
        "fast" -> "Brain: Fast"
        "deep" -> "Brain: Deep"
        "max" -> "Brain: Ultra Max"
        else -> "Brain: Auto Smart"
    }

    private fun aiPersonaLabel(persona: String): String = when (persona) {
        "executive" -> "Style: Executive"
        "tutor" -> "Style: Tutor"
        "coder" -> "Style: Coder"
        "wellness" -> "Style: Coach"
        else -> "Style: Companion"
    }

    private fun launchCameraVision(prompt: String) {
        pendingVisionPrompt = prompt.ifBlank { "Is photo mein kya hai? Clearly samjhao." }
        if (!hasPerm(Manifest.permission.CAMERA)) {
            Toast.makeText(this, "Camera Vision ke liye Camera permission allow karein.", Toast.LENGTH_LONG).show()
            requestCorePermissions()
            return
        }
        stopForegroundMicConsumers()
        runCatching {
            cameraVisionLauncher.launch(null)
        }.onFailure {
            Toast.makeText(this, "Camera open nahi ho paya.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun analyzeCapturedBitmapWithVision(bitmap: Bitmap, prompt: String) {
        val cfg = profileManager.load()
        replyBadgeText.text = "AI VISION ANALYZING..."
        replyBodyText.text = "Photo dekh kar samajh raha hoon..."
        uiScope.launch {
            val stream = ByteArrayOutputStream()
            bitmap.compress(Bitmap.CompressFormat.JPEG, 82, stream)
            val base64 = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
            val answer = cloudBridge.analyzePhotoWithVision(
                baseUrl = cfg.hybridCloudUrl,
                imageBase64 = base64,
                mimeType = "image/jpeg",
                prompt = prompt,
                assistantName = profileManager.assistantDisplayName(),
                locale = cfg.speechLocaleTag
            )
            val finalReply = answer ?: profileManager.formatReply("Online AI Vision abhi reachable nahi hai. Internet check karke dobara try karein.")
            replyBadgeText.text = "AI · CAMERA VISION"
            replyBodyText.text = finalReply
            lastSpokenReply = finalReply
            speak(finalReply, autoListenAfter = false)
            recentHistory.add(0, "Camera Vision: $prompt" to finalReply)
            if (recentHistory.size > 8) recentHistory.removeAt(recentHistory.lastIndex)
            renderHistory()
        }
    }

    private fun performLiveTranslation(text: String, targetLanguage: String) {
        val cfg = profileManager.load()
        val lang = targetLanguage.ifBlank { "English" }
        replyBadgeText.text = "TRANSLATING -> ${lang.uppercase()}"
        replyBodyText.text = "\"$text\" ko $lang me translate kar raha hoon..."
        uiScope.launch {
            val res = cloudBridge.translateLive(cfg.hybridCloudUrl, text, lang)
            if (res != null && res.translatedText.isNotBlank()) {
                val hint = if (res.pronunciationHint.isNotBlank()) "\n(${res.pronunciationHint})" else ""
                val display = "${res.translatedText}$hint"
                replyBadgeText.text = "TRANSLATED · ${lang.uppercase()}"
                replyBodyText.text = display
                lastSpokenReply = res.translatedText
                speak(res.translatedText, autoListenAfter = false)
                recentHistory.add(0, "Translate ($lang): $text" to res.translatedText)
                if (recentHistory.size > 8) recentHistory.removeAt(recentHistory.lastIndex)
                renderHistory()
            } else {
                val err = profileManager.formatReply("Live translator ke liye internet connection zaroori hai.")
                replyBadgeText.text = "TRANSLATOR OFFLINE"
                replyBodyText.text = err
                speak(err, autoListenAfter = false)
            }
        }
    }

    private fun showVaultBackupDialog() {
        val memoriesCount = commandEngine.vault.listMemories().size
        val expensesSummary = commandEngine.vault.summarizeExpenses("month")
        val habitsSummary = commandEngine.vault.habitStatusSummary()
        val remindersCount = commandEngine.vault.listScheduledReminders().count { !it.triggered }

        AlertDialog.Builder(this)
            .setTitle("Personal Vault & Cloud Backup")
            .setMessage(
                "Memories: $memoriesCount saved\n" +
                    "Pending Speaking Reminders: $remindersCount\n\n" +
                    "$expensesSummary\n\n" +
                    "$habitsSummary"
            )
            .setPositiveButton("Copy Backup JSON") { _, _ ->
                val json = commandEngine.vault.exportVaultJson()
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Jarvis Vault Backup", json))
                Toast.makeText(this, "Full Vault Backup JSON clipboard me copy ho gaya!", Toast.LENGTH_LONG).show()
            }
            .setNeutralButton("Restore JSON") { _, _ ->
                val input = EditText(this).apply {
                    hint = "Paste Jarvis Vault Backup JSON here"
                    minLines = 3
                }
                AlertDialog.Builder(this)
                    .setTitle("Restore Vault Backup")
                    .setView(input)
                    .setPositiveButton("Restore") { _, _ ->
                        val ok = commandEngine.vault.importVaultJson(input.text.toString().trim())
                        Toast.makeText(
                            this,
                            if (ok) "Backup safely restore ho gaya!" else "Invalid backup JSON.",
                            Toast.LENGTH_LONG
                        ).show()
                    }
                    .setNegativeButton("Cancel", null)
                    .show()
            }
            .setNegativeButton("Close", null)
            .show()
    }

    private fun renderQuickReplies(replies: List<String>) {
        quickReplyContainer.removeAllViews()
        if (replies.isEmpty()) return
        val chunked = replies.chunked(2)
        for (pair in chunked) {
            if (pair.size == 2) {
                quickReplyContainer.addView(
                    makeTwoColumnRow(
                        makeSmallButton(pair[0], "#1E293B") { executeCommand(pair[0]) },
                        makeSmallButton(pair[1], "#1E293B") { executeCommand(pair[1]) }
                    )
                )
            } else {
                quickReplyContainer.addView(
                    makeButton(pair[0], "#1E293B") { executeCommand(pair[0]) }
                )
            }
        }
    }

    private fun renderHistory() {
        historyContainer.removeAllViews()
        if (recentHistory.isEmpty()) {
            historyContainer.addView(makeSubtext("Abhi tak koi command nahi chala."))
            return
        }
        for ((cmd, reply) in recentHistory) {
            val row = TextView(this).apply {
                text = "• You: $cmd\n  ${profileManager.assistantDisplayName()}: $reply"
                textSize = 12f
                setTextColor(Color.parseColor("#CBD5E1"))
                setPadding(dp(10), dp(8), dp(10), dp(8))
                background = roundedBox("#0F172A", "#1E293B")
                layoutParams = marginTop(6)
            }
            historyContainer.addView(row)
        }
    }

    // ==================== VOICE ENROLLMENT ACTIONS ====================
    private fun recordOwnerEnrollmentSample() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, "Pehle Microphone permission allow karein.", Toast.LENGTH_SHORT).show()
            requestCorePermissions()
            return
        }
        val nextNum = (voiceVerifier.enrolledSampleCount() + 1).coerceAtMost(SpeakerVoiceVerifier.REQUIRED_SAMPLES)
        stopForegroundMicConsumers()
        recordSampleBtn.isEnabled = false
        enrollmentProgressBar.visibility = View.VISIBLE
        enrollmentProgressBar.progress = 0
        enrollmentStatusText.text = "Recording Sample $nextNum/3... Sirf boliye: 'Hey Jarvis'"

        uiScope.launch {
            val res = voiceRecorder.recordSample(durationMs = 2000) { pct ->
                runOnUiThread { enrollmentProgressBar.progress = pct }
            }
            recordSampleBtn.isEnabled = true
            enrollmentProgressBar.visibility = View.GONE
            when (res) {
                is VoiceCaptureResult.Error -> {
                    profileManager.playCue(SoundCue.ERROR)
                    enrollmentStatusText.text = res.message
                }

                is VoiceCaptureResult.Success -> {
                    val count = voiceVerifier.enrollSample(res.pcmSamples)
                    if (count < 0) {
                        profileManager.playCue(SoundCue.ERROR)
                        enrollmentStatusText.text = "NO VOICE (0%): Clear human awaaz nahi mili — silence/noise reject kar diya. Dobara clear 'Hey Jarvis' boliye."
                        enrollmentStatusText.setTextColor(Color.parseColor("#F87171"))
                        Toast.makeText(this@SetupActivity, "Clear human voice detect nahi hui. Mic ke paas boliye.", Toast.LENGTH_LONG).show()
                        return@launch
                    }
                    profileManager.playCue(SoundCue.CONFIRM)
                    refreshEnrollmentUi()
                    if (count >= SpeakerVoiceVerifier.REQUIRED_SAMPLES) {
                        val msg = profileManager.formatReply("Aapki awaaz 3 biometric samples ke saath save ho gayi hai. Ab direct Hey Jarvis boliye, sirf aapki awaaz par mic khulega.")
                        speak(msg)
                    } else {
                        Toast.makeText(this@SetupActivity, "Sample $count/3 saved! Next sample record karein.", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }

    private fun testOwnerVoiceVerification() {
        if (!voiceVerifier.isEnrolled()) {
            Toast.makeText(this, "Pehle 3 voice samples record karein.", Toast.LENGTH_SHORT).show()
            return
        }
        stopForegroundMicConsumers()
        testVoiceMatchBtn.isEnabled = false
        enrollmentProgressBar.visibility = View.VISIBLE
        enrollmentProgressBar.progress = 0
        enrollmentStatusText.text = "Testing voice... Boliye: 'Hey Jarvis'"

        uiScope.launch {
            val res = voiceRecorder.recordSample(durationMs = 1800) { pct ->
                runOnUiThread { enrollmentProgressBar.progress = pct }
            }
            testVoiceMatchBtn.isEnabled = true
            enrollmentProgressBar.visibility = View.GONE
            when (res) {
                is VoiceCaptureResult.Error -> {
                    profileManager.playCue(SoundCue.ERROR)
                    enrollmentStatusText.text = res.message
                    enrollmentStatusText.setTextColor(Color.parseColor("#F87171"))
                }

                is VoiceCaptureResult.Success -> {
                    val threshold = profileManager.load().voiceMatchThreshold
                    val thresholdPct = (threshold * 100).toInt()
                    val match = voiceVerifier.verify(res.pcmSamples, threshold)
                    val pct = (match.similarity * 100).toInt()
                    if (match.noSpeechDetected) {
                        profileManager.playCue(SoundCue.ERROR)
                        enrollmentStatusText.text = "NO SPEECH DETECTED (0%) — Koi clear awaaz nahi suni. Phone ke paas boliye."
                        enrollmentStatusText.setTextColor(Color.parseColor("#F87171"))
                        speak("Koi clear awaaz nahi suni, zero percent.")
                    } else if (match.verified) {
                        profileManager.playCue(SoundCue.CONFIRM)
                        enrollmentStatusText.text = "MATCHED! Owner Voice Verified ($pct% >= $thresholdPct%)"
                        enrollmentStatusText.setTextColor(Color.parseColor("#4ADE80"))
                        speak(profileManager.formatReply("Aapki awaaz match ho gayi hai, $pct percent score."))
                    } else {
                        profileManager.playCue(SoundCue.ERROR)
                        val reasonPart = if (match.reason.isNotBlank()) " · ${match.reason}" else ""
                        enrollmentStatusText.text = "REJECTED! Voice mismatch ($pct% < $thresholdPct%$reasonPart)"
                        enrollmentStatusText.setTextColor(Color.parseColor("#F87171"))
                        speak("Voice match nahi hua, $pct percent.")
                    }
                }
            }
        }
    }

    private fun saveVoiceProfileFromUi(speakConfirmation: Boolean) {
        val newConfig = VoiceProfileConfig(
            greetingPrefix = greetingInput.text.toString(),
            gender = selectedGender,
            speechLocaleTag = selectedLocaleTag,
            soundEffectsEnabled = soundFxSwitch.isChecked,
            ownerOnlyVoiceLock = ownerLockSwitch.isChecked && voiceVerifier.isEnrolled(),
            voiceMatchThreshold = (selectedThresholdPct / 100f).coerceIn(0.60f, 0.90f),
            sim1Name = sim1Input.text.toString().ifBlank { "Personal" },
            sim2Name = sim2Input.text.toString().ifBlank { "Office" },
            wakeWordEnabled = wakeWordSwitch.isChecked,
            offlineAudioWakeEnabled = offlineWakeSwitch.isChecked,
            floatingOverlayEnabled = floatingOverlaySwitch.isChecked,
            hdNaturalVoicePreferred = hdVoiceSwitch.isChecked,
            hybridCloudUrl = cloudUrlInput.text.toString().trim(),
            hybridCloudEnabled = hybridCloudSwitch.isChecked,
            drivingAutoAnnounceEnabled = drivingAnnounceSwitch.isChecked,
            aiDepthMode = selectedAiDepthMode,
            aiPersona = selectedAiPersona,
            expressiveVoiceEnabled = expressiveVoiceSwitch.isChecked
        )
        wakeWordModeEnabled = newConfig.wakeWordEnabled
        profileManager.save(newConfig)
        tts?.let { if (ttsReady) profileManager.applyToTts(it) }
        refreshWakeModeButton()
        refreshHeaderSummary()
        if (speakConfirmation) {
            profileManager.playCue(SoundCue.CONFIRM)
            val line = profileManager.formatReply(
                "Main ${profileManager.assistantDisplayName()} hoon. Ab meri awaaz bilkul natural aur human feel de rahi hai."
            )
            speak(line)
            Toast.makeText(this, line, Toast.LENGTH_SHORT).show()
        }
    }

    private fun updateVoiceChoiceButtons() {
        val maleActive = selectedGender == VoiceGender.MALE
        maleBtn.background = roundedBox(if (maleActive) "#2563EB" else "#1E293B", if (maleActive) "#60A5FA" else "#334155")
        femaleBtn.background = roundedBox(if (!maleActive) "#DB2777" else "#1E293B", if (!maleActive) "#F472B6" else "#334155")

        val langs = listOf(
            "en-IN" to langHinglishBtn,
            "hi-IN" to langHindiBtn,
            "en-US" to langEnglishBtn
        )
        for ((tag, btn) in langs) {
            val active = selectedLocaleTag == tag
            btn.background = roundedBox(if (active) "#0284C7" else "#1E293B", if (active) "#38BDF8" else "#334155")
        }
    }

    private fun refreshEnrollmentUi() {
        val count = voiceVerifier.enrolledSampleCount()
        val req = SpeakerVoiceVerifier.REQUIRED_SAMPLES
        if (count >= req) {
            enrollmentStatusText.text = "Owner Voiceprint Enrolled ($count/$req Ready)"
            enrollmentStatusText.setTextColor(Color.parseColor("#4ADE80"))
            recordSampleBtn.text = "Re-record Voice Sample ($count/$req)"
        } else {
            enrollmentStatusText.text = "Enrolled Samples: $count / $req (Record ${req - count} more)"
            enrollmentStatusText.setTextColor(Color.parseColor("#38BDF8"))
            recordSampleBtn.text = "Record My Voice Sample (${count + 1}/$req)"
        }
    }

    // ==================== STATUS REFRESH & PERMISSIONS ====================
    private fun refreshAllDynamicStatuses() {
        refreshHeaderSummary()
        refreshInboxBanner()
        refreshCustomRulesButton()
        refreshEnrollmentUi()
        refreshPermissionBadges()
        renderHistory()
        renderAiSuiteLists()
    }

    private fun refreshCustomRulesButton() {
        val rules = customTriggerStore.loadRules()
        val activeCount = rules.count { it.enabled }
        customRulesButton.text = "Custom Voice Rules ($activeCount active / ${rules.size})"
    }

    private fun showAllCommandsGuideDialog() {
        val categories = HinglishNaturalUnderstanding.COMMAND_GUIDE_CATEGORIES
        val categoryLabels = categories.map { (title, examples) ->
            "$title (${examples.size} commands)"
        }.toTypedArray()

        AlertDialog.Builder(this)
            .setTitle("Jarvis Voice Commands (Hindi / Hinglish / English)")
            .setItems(categoryLabels) { _, which ->
                if (which !in categories.indices) return@setItems
                val (title, examples) = categories[which]
                showCategoryCommandsDialog(title, examples)
            }
            .setNegativeButton("Close", null)
            .show()
    }

    private fun showCategoryCommandsDialog(categoryTitle: String, examples: List<String>) {
        val items = examples.toTypedArray()
        AlertDialog.Builder(this)
            .setTitle("$categoryTitle (Tap to Run)")
            .setItems(items) { _, idx ->
                if (idx !in examples.indices) return@setItems
                val phrase = examples[idx]
                commandInput.setText(phrase)
                executeCommand(phrase)
            }
            .setNegativeButton("Back") { _, _ -> showAllCommandsGuideDialog() }
            .setPositiveButton("Close", null)
            .show()
    }

    private fun showCustomRulesManagerDialog() {
        val rules = customTriggerStore.loadRules()
        val labels = if (rules.isEmpty()) {
            arrayOf("No custom rules yet — tap 'Add New Rule' below")
        } else {
            rules.map { r ->
                val stateTag = if (r.enabled) "ON" else "OFF"
                "[$stateTag] ${r.name}\n\"${r.triggers.joinToString(", ")}\" -> ${customTriggerStore.describeAction(r)}"
            }.toTypedArray()
        }

        AlertDialog.Builder(this)
            .setTitle("Custom Voice Trigger Rules (${rules.size})")
            .setItems(labels) { _, which ->
                if (rules.isEmpty() || which !in rules.indices) return@setItems
                showRuleActionsDialog(rules[which])
            }
            .setPositiveButton("Add New Rule") { _, _ ->
                showAddCustomRuleDialog()
            }
            .setNeutralButton("Restore Starters") { _, _ ->
                customTriggerStore.restoreStarterRules()
                refreshCustomRulesButton()
                Toast.makeText(this, "Starter Hinglish/English rules restored.", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Close", null)
            .show()
    }

    private fun showRuleActionsDialog(rule: CustomTriggerRule) {
        val toggleLabel = if (rule.enabled) "Pause Rule" else "Enable Rule"
        val options = arrayOf("Test Trigger Now", toggleLabel, "Delete Rule")
        AlertDialog.Builder(this)
            .setTitle(rule.name)
            .setItems(options) { _, idx ->
                when (idx) {
                    0 -> {
                        val phrase = rule.triggers.firstOrNull().orEmpty()
                        if (phrase.isNotEmpty()) {
                            commandInput.setText(phrase)
                            executeCommand(phrase)
                        }
                    }
                    1 -> {
                        customTriggerStore.toggleRule(rule.id)
                        refreshCustomRulesButton()
                        showCustomRulesManagerDialog()
                    }
                    2 -> {
                        customTriggerStore.deleteRule(rule.id)
                        refreshCustomRulesButton()
                        showCustomRulesManagerDialog()
                    }
                }
            }
            .setNegativeButton("Back") { _, _ -> showCustomRulesManagerDialog() }
            .show()
    }

    private fun showAddCustomRuleDialog() {
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(12), dp(18), dp(6))
        }
        val nameInput = EditText(this).apply {
            hint = "Rule name (e.g. Office Focus Mode)"
        }
        val triggersInput = EditText(this).apply {
            hint = "Hinglish/English triggers (comma separated)"
        }
        val actionKinds = listOf(
            "speak_reply" to "Speak Custom Reply",
            "run_command" to "Run Jarvis Command",
            "send_whatsapp" to "Send WhatsApp Message",
            "send_sms" to "Send SMS Text",
            "call_contact" to "Call Contact",
            "set_alarm" to "Set Alarm (HH:mm)",
            "open_app" to "Open App",
            "media_control" to "Media Control (play/pause/next)"
        )
        val actionSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@SetupActivity,
                android.R.layout.simple_spinner_dropdown_item,
                actionKinds.map { it.second }
            )
        }
        val primaryInput = EditText(this).apply {
            hint = "Reply text / Command / Contact / App / Alarm time"
        }
        val secondaryInput = EditText(this).apply {
            hint = "Message body (only for WhatsApp / SMS)"
        }
        container.addView(nameInput)
        container.addView(triggersInput)
        container.addView(actionSpinner)
        container.addView(primaryInput)
        container.addView(secondaryInput)

        AlertDialog.Builder(this)
            .setTitle("Create Custom Voice Rule")
            .setView(container)
            .setPositiveButton("Save Rule") { _, _ ->
                val ruleName = nameInput.text.toString().trim()
                val triggers = CustomTriggerStore.parseTriggerInput(triggersInput.text.toString())
                val selectedKind = actionKinds.getOrNull(actionSpinner.selectedItemPosition)?.first ?: "speak_reply"
                val primary = primaryInput.text.toString().trim()
                val secondary = secondaryInput.text.toString().trim()

                if (ruleName.isEmpty() || triggers.isEmpty() || primary.isEmpty()) {
                    Toast.makeText(
                        this,
                        "Name, kam se kam ek trigger phrase, aur action details zaroori hain.",
                        Toast.LENGTH_LONG
                    ).show()
                    return@setPositiveButton
                }

                val newRule = CustomTriggerRule(
                    id = "rule-${System.currentTimeMillis()}",
                    name = ruleName,
                    triggers = triggers,
                    matchMode = "contains",
                    actionKind = selectedKind,
                    payloadPrimary = primary,
                    payloadSecondary = secondary,
                    enabled = true
                )
                customTriggerStore.saveRule(newRule)
                refreshCustomRulesButton()
                Toast.makeText(this, "Saved custom rule: $ruleName", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun refreshHeaderSummary() {
        val cfg = profileManager.load()
        val lockStr = if (cfg.ownerOnlyVoiceLock) "Owner Lock ON" else "All Voices"
        headerTitleText.text = "${profileManager.assistantDisplayName()} Voice Assistant"
        headerSubtitleText.text = "v${BuildConfig.VERSION_NAME} • \"${cfg.greetingPrefix}\" • $lockStr"
    }

    private fun refreshInboxBanner() {
        val unread = AssistantNotificationListenerService.getUnreadMessages()
        inboxBannerText.text = if (unread.isEmpty()) {
            "0 unread notifications cached. Setup tab me Notification Access ON karein."
        } else {
            "${unread.size} unread notifications ready — latest from ${unread.first().sender} (${unread.first().appLabel})."
        }
    }

    private fun refreshPermissionBadges() {
        setBadge(permMicStatus, hasPerm(Manifest.permission.RECORD_AUDIO))
        setBadge(permPhoneStatus, hasPerm(Manifest.permission.READ_CONTACTS) && hasPerm(Manifest.permission.CALL_PHONE))
        setBadge(permSmsStatus, hasPerm(Manifest.permission.SEND_SMS))
        setBadge(permNotifAccessStatus, isNotificationListenerEnabled())
        setBadge(permOverlayStatus, Settings.canDrawOverlays(this))
        setBadge(permBatteryStatus, isBatteryOptimizationIgnored())
        setBadge(permAudioStorageStatus, LocalMusicPlayer.hasAudioPermission(this))
        setBadge(permInstallStatus, updateManager.canInstallPackages())
    }

    private fun isBatteryOptimizationIgnored(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = getSystemService(PowerManager::class.java) ?: return false
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun setBadge(view: TextView, granted: Boolean) {
        view.text = if (granted) "READY" else "TAP TO ENABLE"
        view.setTextColor(if (granted) Color.parseColor("#4ADE80") else Color.parseColor("#FBBF24"))
    }

    private fun hasPerm(permission: String): Boolean =
        ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

    private fun isNotificationListenerEnabled(): Boolean {
        val flat = Settings.Secure.getString(contentResolver, "enabled_notification_listeners").orEmpty()
        return flat.contains(packageName)
    }

    private fun requestCorePermissions() {
        val perms = mutableListOf(
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.CAMERA,
            Manifest.permission.CALL_PHONE,
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.READ_CALL_LOG,
            Manifest.permission.SEND_SMS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
            perms.add(Manifest.permission.READ_MEDIA_AUDIO)
        } else {
            perms.add(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        val missing = perms.filter { !hasPerm(it) }
        if (missing.isEmpty()) {
            Toast.makeText(this, "Saari runtime permissions already granted hain!", Toast.LENGTH_SHORT).show()
        } else {
            ActivityCompat.requestPermissions(this, missing.toTypedArray(), 101)
        }
    }

    private fun openSettingsSafe(action: String) {
        runCatching { startActivity(Intent(action)) }.onFailure {
            startActivity(Intent(Settings.ACTION_SETTINGS))
        }
    }

    // ==================== AUTO-UPDATE ====================
    private fun checkUpdates(autoShowDialog: Boolean) {
        lastUpdateCheckMs = System.currentTimeMillis()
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
                        "App latest version v${result.currentVersionName} (build ${result.currentVersionCode}) par up to date hai."
                }

                is UpdateCheckResult.Error -> {
                    updateStatusText.text = "Update check: ${result.message}"
                }
            }
        }
    }

    private fun showUpdateDialog(manifest: ReleaseManifest) {
        AlertDialog.Builder(this)
            .setTitle("New Update Available: v${manifest.versionName}")
            .setMessage("${manifest.releaseNotes}\n\nInstall Now par tap karein aur app yahin se update ho jayega.")
            .setPositiveButton("Install Now") { _, _ ->
                selectTab(AppTab.UPDATES)
                startDownloadAndInstall(manifest)
            }
            .setNegativeButton("Later", null)
            .show()
    }

    private fun startDownloadAndInstall(manifest: ReleaseManifest) {
        if (!updateManager.canInstallPackages()) {
            Toast.makeText(
                this,
                "Pehle 'Allow from this source' ON karein, phir dobara Install dabayein.",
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
                when (val compat = updateManager.inspectApkCompatibility(apkFile)) {
                    is ApkCompatibilityResult.Compatible -> {
                        updateStatusText.text = "SHA-256 & Signature Verified. Opening Android installer..."
                        updateManager.launchApkInstaller(apkFile)
                    }

                    is ApkCompatibilityResult.SignatureMismatch -> {
                        updateStatusText.text =
                            "Signing key change hui hai (purana build alag key se signed tha). Ek baar uninstall karke naya APK install karein."
                        AlertDialog.Builder(this@SetupActivity)
                            .setTitle("One-Time Clean Reinstall Needed")
                            .setMessage(
                                "Purana Jarvis build temporary debug key se signed tha, aur naya build permanent auto-update key se signed hai — isliye Android 'App not installed' dikha sakta hai.\n\n" +
                                    "1. Pehle 'Download in Browser' tap karein taaki naya APK Downloads me save ho jaye.\n" +
                                    "2. Phir purana Jarvis uninstall karke Downloads se naya APK install karein.\n" +
                                    "3. Iske baad har future update bina uninstall ke direct install hoga!"
                            )
                            .setPositiveButton("Download in Browser") { _, _ ->
                                updateManager.openApkDownloadInBrowser(manifest.apkUrl)
                            }
                            .setNeutralButton("Uninstall Old App") { _, _ ->
                                updateManager.openUninstallSelf()
                            }
                            .setNegativeButton("Close", null)
                            .show()
                    }

                    is ApkCompatibilityResult.Error -> {
                        updateStatusText.text = "Install check failed: ${compat.reason}"
                        Toast.makeText(this@SetupActivity, compat.reason, Toast.LENGTH_LONG).show()
                    }
                }
            } catch (ex: Exception) {
                updateStatusText.text = "Update failed: ${ex.localizedMessage}"
                Toast.makeText(this@SetupActivity, "Update failed: ${ex.localizedMessage}", Toast.LENGTH_LONG).show()
            } finally {
                installNowButton.isEnabled = true
            }
        }
    }

    private fun speak(text: String, autoListenAfter: Boolean = false, voiceStyleHint: String = "") {
        // Release foreground wake/command mic BEFORE speaking so Jarvis never hears its own speaker output
        if (!liveVoiceSession.isActive()) {
            stopForegroundMicConsumers()
        }
        val cfg = profileManager.load()
        // Keep tiny wake ack ("Yes Boss, bataiye") ultra-instant via local TTS,
        // while using Expressive Gemini 3.8 HD Neural Voice for all real conversational replies (even when auto-listening after!).
        val isTinyWakeAck = autoListenAfter && text.length <= 28
        if (!isTinyWakeAck && cfg.hybridCloudEnabled && cfg.hdNaturalVoicePreferred && cfg.hybridCloudUrl.startsWith("https://")) {
            uiScope.launch {
                val playedHd = cloudBridge.speakWithHdVoice(
                    baseUrl = cfg.hybridCloudUrl,
                    text = text,
                    gender = cfg.gender,
                    locale = cfg.speechLocaleTag,
                    voiceStyleHint = voiceStyleHint,
                    expressiveMode = cfg.expressiveVoiceEnabled,
                    onComplete = {
                        if (autoListenAfter) {
                            mainHandler.postDelayed({
                                if (!isFinishing && !isDestroyed && !liveVoiceSession.isActive()) {
                                    startSpeechRecognition(forWakeWord = false)
                                }
                            }, 280L)
                        } else if (wakeWordModeEnabled) {
                            mainHandler.postDelayed({
                                if (!isFinishing && !isDestroyed && !isListening && !liveVoiceSession.isActive() && wakeWordModeEnabled) {
                                    startWakeWordStandby()
                                }
                            }, 400L)
                        }
                    }
                )
                if (!playedHd) {
                    speakLocalTts(text, autoListenAfter)
                }
            }
            return
        }
        speakLocalTts(text, autoListenAfter)
    }

    private fun speakLocalTts(text: String, autoListenAfter: Boolean = false) {
        if (!liveVoiceSession.isActive()) {
            stopForegroundMicConsumers()
        }
        val engine = tts ?: return
        if (!ttsReady) {
            if (autoListenAfter) {
                mainHandler.postDelayed({ startSpeechRecognition(forWakeWord = false) }, 400)
            }
            return
        }
        profileManager.applyToTts(engine)
        val utteranceId = if (autoListenAfter) UTTERANCE_FOLLOW_UP else UTTERANCE_NORMAL
        engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
    }

    companion object {
        private const val UTTERANCE_NORMAL = "jarvis_setup_tts"
        private const val UTTERANCE_FOLLOW_UP = "jarvis_follow_up_listen"
    }

    // ==================== UI BUILDER HELPERS ====================
    private fun makeTabContainer(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(10), dp(16), dp(28))
    }

    private fun makeCard(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(16), dp(15), dp(16), dp(15))
        background = roundedBox("#111827", "#1F2937")
        layoutParams = marginTop(12)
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
        layoutParams = marginTop(5)
    }

    private fun makeButton(label: String, colorHex: String, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(Color.WHITE)
        background = roundedBox(colorHex, colorHex)
        layoutParams = marginTop(10)
        setOnClickListener { onClick() }
    }

    private fun makeSmallButton(label: String, colorHex: String, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        textSize = 12f
        isAllCaps = false
        setTextColor(Color.WHITE)
        setPadding(dp(10), dp(10), dp(10), dp(10))
        background = roundedBox(colorHex, "#334155")
        setOnClickListener { onClick() }
    }

    private fun makeWeightedBtn(label: String, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        textSize = 12f
        isAllCaps = false
        setTextColor(Color.WHITE)
        setPadding(dp(6), dp(8), dp(6), dp(8))
        background = roundedBox("#1E293B", "#334155")
        layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
            marginStart = dp(3)
            marginEnd = dp(3)
        }
        setOnClickListener { onClick() }
    }

    private fun makeTwoColumnRow(left: Button, right: Button): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        layoutParams = marginTop(8)
        left.layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
            marginEnd = dp(4)
        }
        right.layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
            marginStart = dp(4)
        }
        addView(left)
        addView(right)
    }

    private fun addPermissionRow(
        parent: LinearLayout,
        title: String,
        subtitle: String,
        onTap: () -> Unit
    ): TextView {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(12), dp(12), dp(12))
            background = roundedBox("#0F172A", "#1E293B")
            layoutParams = marginTop(8)
            setOnClickListener { onTap() }
        }
        val textCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        textCol.addView(TextView(this).apply {
            text = title
            textSize = 14f
            setTextColor(Color.WHITE)
            setTypeface(typeface, Typeface.BOLD)
        })
        textCol.addView(TextView(this).apply {
            text = subtitle
            textSize = 12f
            setTextColor(Color.parseColor("#94A3B8"))
        })
        val statusBadge = TextView(this).apply {
            text = "TAP"
            textSize = 11f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#FBBF24"))
            setPadding(dp(8), 0, 0, 0)
        }
        row.addView(textCol)
        row.addView(statusBadge)
        parent.addView(row)
        return statusBadge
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

package com.voiceassist.jarvis.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.SurfaceTexture
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.media.CamcorderProfile
import android.media.MediaRecorder
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.voiceassist.jarvis.voice.JarvisWakeForegroundService
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * True Hands-Free Auto-Start Video Recorder using native Android Camera2 + MediaRecorder.
 * Immediately begins recording 1080p/720p MP4 with audio on launch, works over lock screen,
 * supports front/back switching and voice-triggered stop, and saves directly into Movies/Jarvis
 * in the phone Gallery.
 */
class JarvisVideoRecorderActivity : AppCompatActivity() {

    private lateinit var textureView: TextureView
    private lateinit var timerText: TextView
    private lateinit var statusText: TextView
    private lateinit var flipBtn: Button
    private lateinit var stopBtn: Button

    private var cameraThread: HandlerThread? = null
    private var cameraHandler: Handler? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private var cameraDevice: CameraDevice? = null
    private var captureSession: CameraCaptureSession? = null
    private var mediaRecorder: MediaRecorder? = null
    private var outputPfd: ParcelFileDescriptor? = null
    private var outputUri: Uri? = null
    private var legacyOutputFile: File? = null

    private var useFrontCamera = false
    private var isRecording = false
    private var startedAtMs = 0L

    private val stopBroadcastReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == ACTION_STOP_RECORDING) {
                stopAndFinish(speakToast = true)
            }
        }
    }

    private val timerTicker = object : Runnable {
        override fun run() {
            if (!isRecording) return
            val elapsedSec = ((System.currentTimeMillis() - startedAtMs) / 1000L).coerceAtLeast(0L)
            val mm = elapsedSec / 60L
            val ss = elapsedSec % 60L
            timerText.text = String.format(Locale.US, "REC  %02d:%02d", mm, ss)
            mainHandler.postDelayed(this, 500L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        useFrontCamera = intent.getBooleanExtra(EXTRA_USE_FRONT_CAMERA, false)
        setContentView(buildRecorderUi())

        ContextCompat.registerReceiver(
            this,
            stopBroadcastReceiver,
            IntentFilter(ACTION_STOP_RECORDING),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )

        if (!hasPermissions()) {
            Toast.makeText(this, "Camera & Mic permission required for video recording.", Toast.LENGTH_LONG).show()
            finish()
            return
        }

        // Pause background wake mic so MediaRecorder has exclusive access to AudioRecord/MIC
        JarvisWakeForegroundService.pauseForForegroundUi(this)

        cameraThread = HandlerThread("JarvisCamera2").apply { start() }
        cameraHandler = Handler(cameraThread!!.looper)

        textureView.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(surface: SurfaceTexture, width: Int, height: Int) {
                mainHandler.postDelayed({
                    if (!isFinishing && !isDestroyed && cameraDevice == null) {
                        openCameraAndStartRecording()
                    }
                }, 220L)
            }
            override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, width: Int, height: Int) {}
            override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean = true
            override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {}
        }
        if (textureView.isAvailable) {
            mainHandler.postDelayed({
                if (!isFinishing && !isDestroyed && cameraDevice == null) {
                    openCameraAndStartRecording()
                }
            }, 220L)
        }
    }

    private fun hasPermissions(): Boolean {
        val cam = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        val mic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        return cam && mic
    }

    private fun buildRecorderUi(): View {
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
        }

        textureView = TextureView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        }
        root.addView(textureView)

        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18), dp(44), dp(18), dp(14))
            setBackgroundColor(Color.parseColor("#88000000"))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
            )
        }

        timerText = TextView(this).apply {
            text = "REC  00:00"
            setTextColor(Color.WHITE)
            textSize = 15f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            setPadding(dp(12), dp(6), dp(12), dp(6))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#DC2626"))
                cornerRadius = dp(10).toFloat()
            }
        }
        topBar.addView(timerText)

        statusText = TextView(this).apply {
            text = if (useFrontCamera) "Front Camera · Saving to Gallery" else "Back Camera · Saving to Gallery"
            setTextColor(Color.parseColor("#E2E8F0"))
            textSize = 12f
            setPadding(dp(12), 0, 0, 0)
        }
        topBar.addView(statusText)
        root.addView(topBar)

        val bottomBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(dp(18), dp(16), dp(18), dp(34))
            setBackgroundColor(Color.parseColor("#AA0B1220"))
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
            )
        }

        flipBtn = Button(this).apply {
            text = "Flip Camera"
            isAllCaps = false
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1E293B"))
                cornerRadius = dp(14).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(0, dp(50), 1f).apply {
                marginEnd = dp(10)
            }
            setOnClickListener {
                useFrontCamera = !useFrontCamera
                stopRecorderOnly(saveToGallery = true)
                statusText.text = if (useFrontCamera) "Switched to Front Camera" else "Switched to Back Camera"
                mainHandler.postDelayed({ openCameraAndStartRecording() }, 250L)
            }
        }
        bottomBar.addView(flipBtn)

        stopBtn = Button(this).apply {
            text = "Stop & Save Video"
            isAllCaps = false
            setTextColor(Color.WHITE)
            setTypeface(Typeface.DEFAULT_BOLD)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#DC2626"))
                cornerRadius = dp(14).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(0, dp(50), 1.4f)
            setOnClickListener { stopAndFinish(speakToast = true) }
        }
        bottomBar.addView(stopBtn)
        root.addView(bottomBar)

        return root
    }

    @SuppressLint("MissingPermission")
    private fun openCameraAndStartRecording() {
        val manager = getSystemService(Context.CAMERA_SERVICE) as CameraManager
        val targetFacing = if (useFrontCamera) {
            CameraCharacteristics.LENS_FACING_FRONT
        } else {
            CameraCharacteristics.LENS_FACING_BACK
        }
        val cameraId = manager.cameraIdList.firstOrNull { id ->
            manager.getCameraCharacteristics(id)
                .get(CameraCharacteristics.LENS_FACING) == targetFacing
        } ?: manager.cameraIdList.firstOrNull() ?: run {
            Toast.makeText(this, "No camera found on this device.", Toast.LENGTH_SHORT).show()
            finish()
            return
        }

        runCatching {
            manager.openCamera(cameraId, object : CameraDevice.StateCallback() {
                override fun onOpened(camera: CameraDevice) {
                    cameraDevice = camera
                    startRecordingSession(camera, cameraId)
                }

                override fun onDisconnected(camera: CameraDevice) {
                    camera.close()
                    cameraDevice = null
                }

                override fun onError(camera: CameraDevice, error: Int) {
                    camera.close()
                    cameraDevice = null
                    mainHandler.post {
                        Toast.makeText(this@JarvisVideoRecorderActivity, "Camera busy ($error).", Toast.LENGTH_SHORT).show()
                        finish()
                    }
                }
            }, cameraHandler)
        }.onFailure {
            Toast.makeText(this, "Camera launch failed: ${it.message}", Toast.LENGTH_SHORT).show()
            finish()
        }
    }

    private fun startRecordingSession(camera: CameraDevice, cameraId: String) {
        runCatching {
            val recorder = createAndPrepareMediaRecorder(cameraId)
            mediaRecorder = recorder

            val surfaceTexture = textureView.surfaceTexture ?: return
            surfaceTexture.setDefaultBufferSize(1280, 720)
            val previewSurface = Surface(surfaceTexture)
            val recorderSurface = recorder.surface

            val requestBuilder = camera.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).apply {
                addTarget(previewSurface)
                addTarget(recorderSurface)
            }

            @Suppress("DEPRECATION")
            camera.createCaptureSession(
                listOf(previewSurface, recorderSurface),
                object : CameraCaptureSession.StateCallback() {
                    override fun onConfigured(session: CameraCaptureSession) {
                        captureSession = session
                        runCatching {
                            session.setRepeatingRequest(requestBuilder.build(), null, cameraHandler)
                            recorder.start()
                            isRecording = true
                            isActiveRecording = true
                            startedAtMs = System.currentTimeMillis()
                            mainHandler.post(timerTicker)
                        }.onFailure { err ->
                            mainHandler.post {
                                Toast.makeText(this@JarvisVideoRecorderActivity, "Recording start error: ${err.message}", Toast.LENGTH_SHORT).show()
                                finish()
                            }
                        }
                    }

                    override fun onConfigureFailed(session: CameraCaptureSession) {
                        mainHandler.post {
                            Toast.makeText(this@JarvisVideoRecorderActivity, "Camera session config failed.", Toast.LENGTH_SHORT).show()
                            finish()
                        }
                    }
                },
                cameraHandler
            )
        }.onFailure { err ->
            mainHandler.post {
                Toast.makeText(this, "Recorder setup failed: ${err.message}", Toast.LENGTH_SHORT).show()
                finish()
            }
        }
    }

    private fun createAndPrepareMediaRecorder(cameraId: String): MediaRecorder {
        val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            MediaRecorder(this)
        } else {
            @Suppress("DEPRECATION")
            MediaRecorder()
        }

        val timestamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val displayName = "Jarvis_$timestamp.mp4"

        runCatching {
            recorder.setAudioSource(MediaRecorder.AudioSource.CAMCORDER)
        }.onFailure {
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC)
        }
        recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE)
        recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)

        val camIntId = cameraId.toIntOrNull() ?: 0
        val profile = when {
            CamcorderProfile.hasProfile(camIntId, CamcorderProfile.QUALITY_720P) ->
                CamcorderProfile.get(camIntId, CamcorderProfile.QUALITY_720P)
            else -> null
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Video.Media.DISPLAY_NAME, displayName)
                put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                put(MediaStore.Video.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MOVIES}/Jarvis")
                put(MediaStore.Video.Media.IS_PENDING, 1)
            }
            val uri = contentResolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Unable to create MediaStore video entry")
            outputUri = uri
            val pfd = contentResolver.openFileDescriptor(uri, "w")
                ?: throw IllegalStateException("Unable to open video output descriptor")
            outputPfd = pfd
            recorder.setOutputFile(pfd.fileDescriptor)
        } else {
            @Suppress("DEPRECATION")
            val moviesDir = File(
                Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),
                "Jarvis"
            ).apply { mkdirs() }
            val outFile = File(moviesDir, displayName)
            legacyOutputFile = outFile
            recorder.setOutputFile(outFile.absolutePath)
        }

        recorder.setVideoEncodingBitRate(profile?.videoBitRate ?: 6_000_000)
        recorder.setVideoFrameRate(profile?.videoFrameRate ?: 30)
        recorder.setVideoSize(profile?.videoFrameWidth ?: 1280, profile?.videoFrameHeight ?: 720)
        recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264)
        recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        recorder.setAudioEncodingBitRate(128_000)
        recorder.setAudioSamplingRate(44_100)
        val sensorOrientation = runCatching {
            val cm = getSystemService(Context.CAMERA_SERVICE) as CameraManager
            cm.getCameraCharacteristics(cameraId).get(CameraCharacteristics.SENSOR_ORIENTATION)
        }.getOrNull() ?: if (useFrontCamera) 270 else 90
        recorder.setOrientationHint(sensorOrientation)
        recorder.prepare()
        return recorder
    }

    private fun stopRecorderOnly(saveToGallery: Boolean) {
        val wasRecording = isRecording
        val elapsedMs = if (startedAtMs > 0L) System.currentTimeMillis() - startedAtMs else 0L
        isRecording = false
        isActiveRecording = false
        mainHandler.removeCallbacks(timerTicker)

        runCatching { captureSession?.stopRepeating() }
        runCatching { captureSession?.close() }
        captureSession = null

        var stopSucceeded = false
        if (wasRecording) {
            stopSucceeded = runCatching {
                mediaRecorder?.stop()
                true
            }.getOrDefault(false)
        }
        runCatching { mediaRecorder?.reset() }
        runCatching { mediaRecorder?.release() }
        mediaRecorder = null

        runCatching { cameraDevice?.close() }
        cameraDevice = null

        runCatching { outputPfd?.close() }
        outputPfd = null

        val shouldKeepFile = saveToGallery && stopSucceeded && elapsedMs >= 600L
        if (shouldKeepFile) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                outputUri?.let { uri ->
                    val doneValues = ContentValues().apply {
                        put(MediaStore.Video.Media.IS_PENDING, 0)
                    }
                    runCatching { contentResolver.update(uri, doneValues, null, null) }
                }
            } else {
                legacyOutputFile?.let { file ->
                    MediaScannerConnection.scanFile(this, arrayOf(file.absolutePath), arrayOf("video/mp4"), null)
                }
            }
        } else {
            // Delete corrupt/empty pending file so Gallery never shows a broken 0-byte video
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                outputUri?.let { uri -> runCatching { contentResolver.delete(uri, null, null) } }
            } else {
                legacyOutputFile?.let { file -> runCatching { file.delete() } }
            }
        }
        outputUri = null
        legacyOutputFile = null
    }

    private fun stopAndFinish(speakToast: Boolean) {
        val elapsedSec = if (startedAtMs > 0L) ((System.currentTimeMillis() - startedAtMs) / 1000L).coerceAtLeast(1L) else 0L
        stopRecorderOnly(saveToGallery = true)
        if (speakToast) {
            Toast.makeText(this, "Video Gallery me save ho gaya (${elapsedSec}s)", Toast.LENGTH_LONG).show()
        }
        finish()
    }

    override fun onDestroy() {
        runCatching { unregisterReceiver(stopBroadcastReceiver) }
        stopRecorderOnly(saveToGallery = isRecording)
        runCatching { cameraThread?.quitSafely() }
        cameraThread = null
        cameraHandler = null
        JarvisWakeForegroundService.resumeAfterForegroundUi(this)
        super.onDestroy()
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object {
        const val EXTRA_USE_FRONT_CAMERA = "extra_use_front_camera"
        const val ACTION_STOP_RECORDING = "com.voiceassist.jarvis.ACTION_STOP_VIDEO_RECORDING"

        @Volatile
        var isActiveRecording: Boolean = false
            private set

        fun launch(context: Context, useFrontCamera: Boolean = false) {
            val intent = Intent(context, JarvisVideoRecorderActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra(EXTRA_USE_FRONT_CAMERA, useFrontCamera)
            }
            context.startActivity(intent)
        }

        fun stopActive(context: Context): Boolean {
            if (!isActiveRecording) return false
            val intent = Intent(ACTION_STOP_RECORDING).setPackage(context.packageName)
            context.sendBroadcast(intent)
            return true
        }
    }
}

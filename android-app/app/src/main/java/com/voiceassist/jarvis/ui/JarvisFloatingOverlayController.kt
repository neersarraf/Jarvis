package com.voiceassist.jarvis.ui

import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView

/**
 * System-wide Floating Jarvis Listening Bar rendered over any open app (WhatsApp, YouTube, Home, Lock Screen)
 * whenever "Hey Jarvis" is triggered in background. Safely no-ops if SYSTEM_ALERT_WINDOW is not granted yet.
 */
class JarvisFloatingOverlayController(private val context: Context) {

    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private var rootView: LinearLayout? = null
    private var titleText: TextView? = null
    private var subtitleText: TextView? = null
    private var statusDot: View? = null
    private val levelBars = mutableListOf<View>()
    private var dismissRunnable: Runnable? = null

    fun canDrawOverlay(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)

    fun show(
        title: String,
        subtitle: String,
        accentHex: String = "#10B981",
        autoDismissMs: Long = 0L,
        onDismissTapped: (() -> Unit)? = null
    ) {
        if (!canDrawOverlay()) return
        mainHandler.post {
            dismissRunnable?.let { mainHandler.removeCallbacks(it) }
            dismissRunnable = null

            if (rootView == null) {
                attachOverlayView(onDismissTapped)
            }
            val safeColor = runCatching { Color.parseColor(accentHex) }
                .getOrDefault(Color.parseColor("#10B981"))
            titleText?.text = title
            subtitleText?.text = subtitle
            statusDot?.background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(safeColor)
            }
            levelBars.forEach { bar ->
                bar.background = GradientDrawable().apply {
                    cornerRadius = dp(2).toFloat()
                    setColor(safeColor)
                }
            }

            if (autoDismissMs > 0L) {
                val r = Runnable { dismiss() }
                dismissRunnable = r
                mainHandler.postDelayed(r, autoDismissMs)
            }
        }
    }

    fun updateAudioLevel(rms01: Float) {
        if (rootView == null) return
        mainHandler.post {
            val weights = floatArrayOf(0.55f, 0.85f, 1.0f, 0.8f, 0.5f)
            levelBars.forEachIndexed { index, bar ->
                val w = weights.getOrElse(index) { 0.7f }
                val targetDp = (6 + (rms01 * 18f * w)).toInt().coerceIn(5, 24)
                val lp = bar.layoutParams
                if (lp != null) {
                    lp.height = dp(targetDp)
                    bar.layoutParams = lp
                }
            }
        }
    }

    fun dismiss() {
        mainHandler.post {
            dismissRunnable?.let { mainHandler.removeCallbacks(it) }
            dismissRunnable = null
            rootView?.let { view ->
                runCatching { windowManager.removeView(view) }
            }
            rootView = null
            titleText = null
            subtitleText = null
            statusDot = null
            levelBars.clear()
        }
    }

    private fun attachOverlayView(onDismissTapped: (() -> Unit)?) {
        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y = dp(42)
        }

        val container = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(12), dp(14), dp(12))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#EE0B1220"))
                cornerRadius = dp(20).toFloat()
                setStroke(dp(1), Color.parseColor("#334155"))
            }
            elevation = dp(10).toFloat()
        }

        val outerWrapper = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), 0, dp(14), 0)
        }

        val dot = View(context).apply {
            layoutParams = LinearLayout.LayoutParams(dp(10), dp(10)).apply {
                marginEnd = dp(10)
            }
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#10B981"))
            }
        }
        statusDot = dot
        container.addView(dot)

        // 5-bar live voice waveform
        val waveRow = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(26)
            ).apply {
                marginEnd = dp(12)
            }
        }
        levelBars.clear()
        repeat(5) {
            val bar = View(context).apply {
                layoutParams = LinearLayout.LayoutParams(dp(3), dp(8)).apply {
                    marginEnd = dp(3)
                }
                background = GradientDrawable().apply {
                    cornerRadius = dp(2).toFloat()
                    setColor(Color.parseColor("#10B981"))
                }
            }
            levelBars.add(bar)
            waveRow.addView(bar)
        }
        container.addView(waveRow)

        val textCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val titleTv = TextView(context).apply {
            setTextColor(Color.parseColor("#F8FAFC"))
            textSize = 14f
            setTypeface(Typeface.DEFAULT_BOLD)
            maxLines = 1
        }
        val subTv = TextView(context).apply {
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 12f
            maxLines = 2
        }
        titleText = titleTv
        subtitleText = subTv
        textCol.addView(titleTv)
        textCol.addView(subTv)
        container.addView(textCol)

        val closeBtn = TextView(context).apply {
            text = "✕"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 16f
            setPadding(dp(10), dp(4), dp(6), dp(4))
            setOnClickListener {
                dismiss()
                onDismissTapped?.invoke()
            }
        }
        container.addView(closeBtn)

        outerWrapper.addView(container)
        val attached = runCatching {
            windowManager.addView(outerWrapper, params)
            true
        }.getOrDefault(false)
        if (attached) {
            rootView = outerWrapper
        } else {
            rootView = null
            titleText = null
            subtitleText = null
            statusDot = null
            levelBars.clear()
        }
    }

    private fun dp(value: Int): Int = (value * context.resources.displayMetrics.density).toInt()
}

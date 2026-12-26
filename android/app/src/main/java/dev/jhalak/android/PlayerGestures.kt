package dev.jhalak.android

import android.annotation.SuppressLint
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import kotlin.math.abs

/**
 * Tap: controls. Double tap: 10 s back or forward at the sides, play in the middle.
 * Drag sideways: seek. Drag up or down: brightness on the left, volume on the right.
 * Hold: double speed. Pinch: fill or fit.
 */
class PlayerGestures(private val surface: View, private val actions: Actions) {
    interface Actions {
        val isLocked: Boolean
        val position: Long
        val length: Long
        var brightness: Float
        var volume: Float
        fun toggleControls()
        fun togglePlay()
        fun skip(seconds: Int)
        fun previewSeek(to: Long, from: Long)
        fun seek(to: Long)
        fun hold(on: Boolean)
        fun fill(on: Boolean)
    }

    private enum class Drag { NONE, SEEK, BRIGHTNESS, VOLUME, IGNORED }

    private var drag = Drag.NONE
    private var from = 0f
    private var seekFrom = 0L
    private var seekTo = 0L
    private var holding = false
    private var pinched = false

    private val edge = 48 * surface.resources.displayMetrics.density

    private val taps = GestureDetector(surface.context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent) = true

        override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            actions.toggleControls()
            return true
        }

        override fun onDoubleTap(e: MotionEvent): Boolean {
            if (actions.isLocked) return true
            when {
                e.x < surface.width / 3f -> actions.skip(-10)
                e.x > surface.width * 2 / 3f -> actions.skip(10)
                else -> actions.togglePlay()
            }
            return true
        }

        override fun onLongPress(e: MotionEvent) {
            if (actions.isLocked || drag != Drag.NONE || pinched) return
            holding = true
            actions.hold(true)
        }

        override fun onScroll(down: MotionEvent?, move: MotionEvent, distanceX: Float, distanceY: Float): Boolean {
            if (down == null || actions.isLocked || holding || pinched || move.pointerCount > 1) return false
            val dx = move.x - down.x
            val dy = move.y - down.y
            if (drag == Drag.NONE) start(down, dx, dy)
            when (drag) {
                Drag.SEEK -> if (actions.length > 0) {
                    // A full swipe covers two minutes, or the whole of a shorter video
                    val span = minOf(actions.length, 120_000L)
                    seekTo = (seekFrom + (dx / surface.width * span).toLong()).coerceIn(0, actions.length)
                    actions.previewSeek(seekTo, seekFrom)
                }
                Drag.BRIGHTNESS -> actions.brightness = from - dy / surface.height * 1.3f
                Drag.VOLUME -> actions.volume = from - dy / surface.height * 1.3f
                else -> {}
            }
            return true
        }
    })

    private fun start(down: MotionEvent, dx: Float, dy: Float) {
        drag = when {
            // Swipes from the top and bottom belong to the system
            down.y < edge || down.y > surface.height - edge -> Drag.IGNORED
            abs(dx) > abs(dy) -> Drag.SEEK
            down.x < surface.width / 2f -> Drag.BRIGHTNESS
            else -> Drag.VOLUME
        }
        when (drag) {
            Drag.SEEK -> {
                seekFrom = actions.position
                seekTo = seekFrom
            }
            Drag.BRIGHTNESS -> from = actions.brightness
            Drag.VOLUME -> from = actions.volume
            else -> {}
        }
    }

    private val pinch = ScaleGestureDetector(surface.context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
            pinched = true
            return !actions.isLocked
        }

        override fun onScaleEnd(detector: ScaleGestureDetector) {
            if (detector.scaleFactor != 1f) actions.fill(detector.scaleFactor > 1f)
        }
    })

    init {
        listen()
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun listen() = surface.setOnTouchListener { _, event ->
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            drag = Drag.NONE
            pinched = false
        }
        pinch.onTouchEvent(event)
        taps.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
            if (drag == Drag.SEEK && event.actionMasked == MotionEvent.ACTION_UP) actions.seek(seekTo)
            if (holding) actions.hold(false)
            holding = false
            drag = Drag.NONE
        }
        true
    }
}

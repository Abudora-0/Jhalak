package dev.jhalak.android

import android.app.AlertDialog
import android.content.Context
import android.content.pm.ActivityInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.widget.ImageButton
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView
import java.io.File
import java.util.Locale
import kotlin.math.roundToInt

@UnstableApi
class PlayerActivity : ComponentActivity(), PlayerGestures.Actions {
    companion object {
        const val PATH = "path"
        private val SPEEDS = floatArrayOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)
        private const val HIDE_AFTER = 3500L
    }

    private lateinit var player: ExoPlayer
    private lateinit var view: PlayerView
    private lateinit var controls: View
    private lateinit var seekBar: SeekBar
    private lateinit var timeText: TextView
    private lateinit var durationText: TextView
    private lateinit var pill: TextView
    private lateinit var unlock: View

    private var playlist: List<Doc> = emptyList()
    private var index = 0
    private val doc get() = playlist[index]
    private var locked = false
    private var turned = false // the rotate button wins over the shape of the video
    private var scrubbing = false
    private var speed = 1f

    private val audio by lazy { getSystemService(Context.AUDIO_SERVICE) as AudioManager }
    private val positions by lazy { getSharedPreferences("resume", Context.MODE_PRIVATE) }

    private val hide = Runnable { showControls(false) }
    private val hidePill = Runnable { pill.visibility = View.GONE }
    private val tick = object : Runnable {
        override fun run() {
            progress()
            seekBar.postDelayed(this, 500)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        val first = incoming()
        if (first == null) {
            finish()
            return
        }
        window.attributes = window.attributes.apply {
            layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        setContentView(R.layout.player)
        view = findViewById(R.id.video)
        controls = findViewById(R.id.controls)
        seekBar = findViewById(R.id.seek)
        timeText = findViewById(R.id.time)
        durationText = findViewById(R.id.duration)
        pill = findViewById(R.id.pill)
        unlock = findViewById(R.id.unlock)

        // Software decoders take over when the phone's own cannot play a file
        val renderers = DefaultRenderersFactory(this).setEnableDecoderFallback(true)
        player = ExoPlayer.Builder(this, renderers).setSeekBackIncrementMs(10_000).setSeekForwardIncrementMs(10_000).build()
        player.setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
        player.setHandleAudioBecomingNoisy(true)
        player.addListener(listener)
        view.player = player
        view.subtitleView?.setStyle(
            CaptionStyleCompat(-1, 0xA6000000.toInt(), 0, CaptionStyleCompat.EDGE_TYPE_NONE, -1, null),
        )

        buttons()
        PlayerGestures(findViewById(R.id.gestures), this)
        ViewCompat.setOnApplyWindowInsetsListener(controls) { v, insets ->
            // The bars stay hidden, so only a notch and bars the user swipes in take room
            val space = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(space.left, space.top, space.right, 0)
            // Android takes sideways swipes along the bottom edge for switching apps, even with the bars
            // hidden. The seek bar has to sit above that strip to be dragged.
            val swiped = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.mandatorySystemGestures()).bottom
            findViewById<View>(R.id.bottom).apply { setPadding(paddingLeft, paddingTop, paddingRight, maxOf(space.bottom, swiped)) }
            insets
        }

        playlist = listOf(first)
        val saved = savedInstanceState?.getString("key")
        play(0)
        folder(first, saved)
    }

    /** The video named by the intent. */
    private fun incoming(): Doc? {
        intent.getStringExtra(PATH)?.let { path ->
            val file = File(path).canonicalFile
            return file.takeIf { it.path.startsWith("/storage/") && it.canRead() }?.let(Docs::fromFile)
        }
        val uri: Uri = intent.data ?: return null
        return runCatching { Docs.fromUri(this, uri, intent.type) }.getOrNull()
    }

    /** The other videos of the folder, for previous and next. */
    private fun folder(first: Doc, resume: String?) {
        val file = first.file ?: return
        Thread {
            val files = Storage.siblings(file, Kind.VIDEO)
            val docs = files.map { if (it == file) first else Docs.fromFile(it) }
            runOnUiThread {
                if (isDestroyed || first !in docs || first !in playlist) return@runOnUiThread
                playlist = docs
                index = docs.indexOf(first)
                neighbours()
                // The process was thrown away while another video of the folder was playing
                docs.indexOfFirst { key(it) == resume }.takeIf { it >= 0 && it != index }?.let(::play)
            }
        }.start()
    }

    private fun key(doc: Doc) = doc.file?.path ?: doc.uri.toString()

    private fun play(to: Int) {
        if (player.mediaItemCount > 0) keepPlace()
        index = to
        val item = MediaItem.Builder()
            .setUri(doc.file?.let(Uri::fromFile) ?: doc.uri)
            .setSubtitleConfigurations(doc.file?.let(::subtitlesBeside) ?: emptyList())
            .build()
        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
            .clearOverrides().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false).build()
        player.setMediaItem(item, positions.getLong(key(doc), 0))
        player.prepare()
        player.play()
        findViewById<TextView>(R.id.title).text = doc.name
        findViewById<TextView>(R.id.detail).text = ""
        findViewById<View>(R.id.failure).visibility = View.GONE
        Recents.add(this, doc)
        findViewById<View>(R.id.delete).visibility = if (doc.file != null && Storage.hasAccess(this)) View.VISIBLE else View.GONE
        neighbours()
        showControls(true)
    }

    /** "film.srt" and "film.en.srt" beside "film.mkv". */
    private fun subtitlesBeside(video: File): List<MediaItem.SubtitleConfiguration> {
        val types = mapOf("srt" to MimeTypes.APPLICATION_SUBRIP, "vtt" to MimeTypes.TEXT_VTT, "ass" to MimeTypes.TEXT_SSA, "ssa" to MimeTypes.TEXT_SSA)
        val stem = video.nameWithoutExtension
        return video.parentFile?.listFiles().orEmpty()
            .filter { types.containsKey(it.extension.lowercase()) && (it.nameWithoutExtension == stem || it.name.startsWith("$stem.")) }
            .sortedBy { it.name }
            .map {
                val language = it.nameWithoutExtension.removePrefix(stem).removePrefix(".")
                MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(it))
                    .setMimeType(types[it.extension.lowercase()])
                    .setLanguage(language.ifEmpty { null })
                    .setLabel(it.name)
                    .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
                    .build()
            }
    }

    private val listener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            view.keepScreenOn = isPlaying
            showControls(controls.visibility == View.VISIBLE)
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = playButton()

        override fun onPlaybackStateChanged(state: Int) {
            playButton()
            progress()
            if (state == Player.STATE_ENDED) {
                positions.edit().remove(key(doc)).apply()
                if (index < playlist.lastIndex) play(index + 1) else showControls(true)
            }
        }

        override fun onVideoSizeChanged(size: VideoSize) {
            if (size.width == 0) return
            val wide = size.width * size.pixelWidthHeightRatio >= size.height
            findViewById<TextView>(R.id.detail).text = "${minOf(size.width, size.height)}p"
            if (!turned) {
                requestedOrientation =
                    if (wide) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            }
        }

        // A file can play picture only or sound only, which looks like a fault without a word
        override fun onTracksChanged(tracks: Tracks) {
            val dead = listOf(C.TRACK_TYPE_VIDEO to "picture", C.TRACK_TYPE_AUDIO to "sound")
                .filter { (type, _) -> tracks.containsType(type) && !tracks.isTypeSupported(type) }
            if (dead.isNotEmpty()) flash("This phone cannot play the ${dead.joinToString(" or ") { it.second }} of this video", 5000)
        }

        override fun onPlayerError(error: PlaybackException) {
            val failure = findViewById<TextView>(R.id.failure)
            failure.text = "This video could not be played.\n${error.errorCodeName}"
            failure.visibility = View.VISIBLE
            showControls(true)
        }
    }

    private fun buttons() {
        findViewById<View>(R.id.back).setOnClickListener { finish() }
        findViewById<View>(R.id.play).setOnClickListener { togglePlay() }
        findViewById<View>(R.id.previous).setOnClickListener { if (player.currentPosition > 3000 || index == 0) player.seekTo(0) else play(index - 1) }
        findViewById<View>(R.id.next).setOnClickListener { if (index < playlist.lastIndex) play(index + 1) }
        findViewById<View>(R.id.speed).setOnClickListener { chooseSpeed() }
        findViewById<View>(R.id.tracks).setOnClickListener { chooseTracks() }
        findViewById<View>(R.id.share).setOnClickListener {
            player.pause()
            share(this, doc)
        }
        findViewById<View>(R.id.delete).setOnClickListener { delete() }
        findViewById<View>(R.id.fit).setOnClickListener { fill(view.resizeMode == AspectRatioFrameLayout.RESIZE_MODE_FIT) }
        findViewById<View>(R.id.rotate).setOnClickListener {
            turned = true
            val portrait = resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT
            requestedOrientation =
                if (portrait) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
        }
        findViewById<View>(R.id.lock).setOnClickListener { lock(true) }
        unlock.setOnClickListener { lock(false) }

        seekBar.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(bar: SeekBar, value: Int, fromUser: Boolean) {
                if (fromUser) timeText.text = clock(value.toLong())
            }

            override fun onStartTrackingTouch(bar: SeekBar) {
                scrubbing = true
                controls.removeCallbacks(hide)
            }

            override fun onStopTrackingTouch(bar: SeekBar) {
                scrubbing = false
                player.seekTo(bar.progress.toLong())
                showControls(true)
            }
        })
    }

    private fun delete() {
        val target = doc
        val file = target.file ?: return
        val playing = player.playWhenReady
        player.pause()
        Trash.ask(this, file, removed = { said -> gone(target, said) }, kept = { player.playWhenReady = playing })
    }

    /** On to the next video of the folder, or out when that was the only one. */
    private fun gone(video: Doc, said: String) {
        positions.edit().remove(key(video)).apply()
        // Stopped first: emptying a playing list would count as reaching its end
        player.stop()
        player.clearMediaItems()
        playlist = playlist - video
        if (playlist.isEmpty()) {
            Toast.makeText(this, said, Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        play(index.coerceAtMost(playlist.lastIndex))
        flash(said)
    }

    private fun neighbours() {
        findViewById<ImageButton>(R.id.next).apply {
            isEnabled = index < playlist.lastIndex
            alpha = if (isEnabled) 1f else 0.35f
        }
    }

    private fun playButton() {
        val playing = player.playWhenReady && player.playbackState != Player.STATE_ENDED
        findViewById<ImageButton>(R.id.play).apply {
            setImageResource(if (playing) R.drawable.ic_pause else R.drawable.ic_play)
            contentDescription = if (playing) "Pause" else "Play"
        }
    }

    private fun progress() {
        val duration = player.duration.takeIf { it != C.TIME_UNSET } ?: 0
        seekBar.max = duration.toInt()
        durationText.text = clock(duration)
        if (scrubbing) return
        seekBar.progress = player.currentPosition.toInt()
        seekBar.secondaryProgress = player.bufferedPosition.toInt()
        timeText.text = clock(player.currentPosition)
    }

    private fun showControls(show: Boolean) {
        val visible = show && !locked
        controls.visibility = if (visible) View.VISIBLE else View.GONE
        unlock.visibility = if (show && locked) View.VISIBLE else View.GONE
        WindowCompat.getInsetsController(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
        controls.removeCallbacks(hide)
        if (show && (locked || player.isPlaying)) controls.postDelayed(hide, HIDE_AFTER)
        controls.post(::liftSubtitles)
    }

    /** Moves subtitles above the bottom bar while it is showing. */
    private fun liftSubtitles() {
        val subtitles = view.subtitleView ?: return
        val bar = findViewById<View>(R.id.bottom)
        var cover = 0f
        if (controls.visibility == View.VISIBLE && subtitles.height > 0) {
            val place = IntArray(2)
            subtitles.getLocationInWindow(place)
            // The text sits a little above the foot of its view, which may already be moved
            val foot = place[1] - subtitles.translationY + subtitles.height * (1 - SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION)
            bar.getLocationInWindow(place)
            cover = (foot - place[1] - bar.paddingTop).coerceAtLeast(0f)
        }
        subtitles.translationY = -cover
    }

    private fun flash(text: String, time: Long = 900) {
        pill.text = text
        pill.visibility = View.VISIBLE
        pill.removeCallbacks(hidePill)
        pill.postDelayed(hidePill, time)
    }

    private fun lock(on: Boolean) {
        locked = on
        requestedOrientation =
            if (on) ActivityInfo.SCREEN_ORIENTATION_LOCKED
            else if (resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT) ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        showControls(true)
    }

    private fun chooseSpeed() {
        val names = SPEEDS.map { "${it.toString().removeSuffix(".0")}x" }.toTypedArray()
        dialog("Speed")
            .setSingleChoiceItems(names, SPEEDS.indexOfFirst { it == speed }) { box, which ->
                speed = SPEEDS[which]
                player.setPlaybackSpeed(speed)
                findViewById<TextView>(R.id.speed).text = names[which]
                box.dismiss()
            }
            .show()
    }

    /** Sound and subtitle tracks in one list each. */
    private fun chooseTracks() {
        val rows = mutableListOf<Pair<String, () -> Unit>>()
        val checked = mutableListOf<Int>()
        for ((type, title) in listOf(C.TRACK_TYPE_AUDIO to "Sound", C.TRACK_TYPE_TEXT to "Subtitles")) {
            val groups = player.currentTracks.groups.filter { it.type == type }
            if (groups.isEmpty()) continue
            val off = type == C.TRACK_TYPE_TEXT && groups.none { it.isSelected }
            if (type == C.TRACK_TYPE_TEXT) {
                if (off) checked.add(rows.size)
                rows.add("$title: off" to {
                    player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                        .clearOverridesOfType(type).setTrackTypeDisabled(type, true).build()
                })
            }
            var n = 0
            for (group in groups) {
                for (track in 0 until group.length) {
                    if (!group.isTrackSupported(track)) continue
                    n++
                    val format = group.getTrackFormat(track)
                    val language = format.language?.takeIf { it != "und" }?.let { Locale.forLanguageTag(it).displayLanguage }
                    val name = format.label ?: language ?: "Track $n"
                    if (group.isTrackSelected(track)) checked.add(rows.size)
                    rows.add("$title: $name" to {
                        player.trackSelectionParameters = player.trackSelectionParameters.buildUpon()
                            .setTrackTypeDisabled(type, false)
                            .setOverrideForType(TrackSelectionOverride(group.mediaTrackGroup, track))
                            .build()
                    })
                }
            }
        }
        if (rows.isEmpty()) return flash("No other tracks")
        dialog("Sound and subtitles")
            .setMultiChoiceItems(rows.map { it.first }.toTypedArray(), BooleanArray(rows.size) { it in checked }) { box, which, _ ->
                rows[which].second()
                box.dismiss()
            }
            .show()
    }

    private fun dialog(title: String) = AlertDialog.Builder(this, R.style.Theme_Jhalak_Dialog).setTitle(title)

    // Gestures

    override val isLocked get() = locked
    override val position get() = player.currentPosition
    override val length get() = player.duration.takeIf { it != C.TIME_UNSET } ?: 0

    override fun toggleControls() = showControls((if (locked) unlock else controls).visibility != View.VISIBLE)

    override fun togglePlay() {
        val ended = player.playbackState == Player.STATE_ENDED
        if (ended) player.seekTo(0)
        if (player.playbackState == Player.STATE_IDLE) player.prepare()
        player.playWhenReady = ended || !player.playWhenReady
    }

    override fun skip(seconds: Int) {
        player.seekTo((player.currentPosition + seconds * 1000).coerceIn(0, length))
        flash(if (seconds > 0) "+$seconds s" else "$seconds s")
        progress()
    }

    override fun previewSeek(to: Long, from: Long) {
        val delta = to - from
        flash("${clock(to)}  (${if (delta < 0) "-" else "+"}${clock(kotlin.math.abs(delta))})", 1500)
    }

    override fun seek(to: Long) {
        player.seekTo(to)
        progress()
    }

    override var brightness: Float
        get() = window.attributes.screenBrightness.takeIf { it >= 0 }
            ?: (android.provider.Settings.System.getInt(contentResolver, android.provider.Settings.System.SCREEN_BRIGHTNESS, 128) / 255f)
        set(value) {
            val set = value.coerceIn(0.01f, 1f)
            window.attributes = window.attributes.apply { screenBrightness = set }
            flash("Brightness ${(set * 100).roundToInt()}%")
        }

    /** 0 to 1 of the phone's media volume. */
    override var volume: Float
        get() = audio.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat() / audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        set(value) {
            val most = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val set = (value.coerceIn(0f, 1f) * most).roundToInt()
            audio.setStreamVolume(AudioManager.STREAM_MUSIC, set, 0)
            flash("Volume ${set * 100 / most}%")
        }

    override fun hold(on: Boolean) {
        player.setPlaybackSpeed(if (on) 2f else speed)
        if (on) flash("2x", 60_000) else pill.visibility = View.GONE
    }

    override fun fill(on: Boolean) {
        view.resizeMode = if (on) AspectRatioFrameLayout.RESIZE_MODE_ZOOM else AspectRatioFrameLayout.RESIZE_MODE_FIT
        flash(if (on) "Fill screen" else "Fit to screen")
    }

    // Life

    private fun keepPlace() {
        val duration = player.duration
        if (duration == C.TIME_UNSET) return
        val at = player.currentPosition
        // Barely started or nearly finished videos begin again from the start
        val worth = at > 10_000 && duration - at > maxOf(15_000, duration * 3 / 100)
        positions.edit().apply { if (worth) putLong(key(doc), at) else remove(key(doc)) }.apply()
    }

    override fun onStart() {
        super.onStart()
        if (playlist.isNotEmpty()) {
            seekBar.post(tick)
            showControls(true)
        }
    }

    override fun onStop() {
        super.onStop()
        if (playlist.isEmpty()) return
        keepPlace()
        player.pause()
        seekBar.removeCallbacks(tick)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (playlist.isNotEmpty()) outState.putString("key", key(doc))
    }

    override fun onDestroy() {
        if (::player.isInitialized) {
            seekBar.removeCallbacks(tick)
            player.release()
        }
        super.onDestroy()
    }
}

/** "1:02:03" or "4:05". */
fun clock(millis: Long): String {
    val s = (millis / 1000).coerceAtLeast(0)
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, s / 60 % 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

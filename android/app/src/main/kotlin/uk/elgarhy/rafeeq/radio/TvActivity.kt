package uk.elgarhy.rafeeq.radio

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.annotation.OptIn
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
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import org.json.JSONArray
import org.json.JSONObject
import kotlin.concurrent.thread

/** Full-screen TV player: tries each link of a channel, reconnects when it drops, steps through the list. */
@OptIn(UnstableApi::class)
class TvActivity : ComponentActivity() {

    companion object {
        private const val TAG = "RafeeqTv"
        private const val RECONNECTS = 4
        private const val START_TIMEOUT = 20_000L
        private const val FIRST_TIMEOUT = 8_000L
        /** Live streams without picture markers need the player to find the pictures itself; on normal ones that stops some decoders. */
        private var unmarked = false // what the last working live stream needed
        /** The list being watched. Kept here because it can be too big for an Intent. */
        private var queue = JSONArray()
        private var index = 0

        fun open(context: Context, list: JSONArray, at: Int) {
            if (list.length() == 0) return
            queue = list
            index = at.coerceIn(0, list.length() - 1)
            context.startActivity(Intent(context, TvActivity::class.java))
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private lateinit var view: PlayerView
    private lateinit var bar: View
    private lateinit var title: TextView
    private lateinit var message: TextView
    private var exo: ExoPlayer? = null
    private var links = emptyList<String>()
    private var link = 0
    private var played = false
    private var reconnects = 0
    private var secondRound = false
    private var split = false // looking for the pictures ourselves on this try
    private var bothWays = false
    private var playlist = false // this link turned out to be an HLS playlist, whatever its name says
    private val formats = DefaultExtractorsFactory()
    private var playing = "" // the id the player is on now
    private var token = 0
    private var vod = false
    private var position = 0L // where a movie or episode continues
    private val again = Runnable { load() }
    private val slow = Runnable { failed(null, "timeout") }
    private val tries = ArrayList<String>() // what happened to each link, shown with the final message
    private val places by lazy { getSharedPreferences("tv_places", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Lang.load(this)
        if (queue.length() == 0) { finish(); return } // the system restarted the app without its list
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        view = PlayerView(this).apply {
            setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
            setShowNextButton(false); setShowPreviousButton(false)
            setShowSubtitleButton(true)
            controllerShowTimeoutMs = 4000
            setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { bar.visibility = it })
        }
        title = TextView(this).apply {
            setTextColor(Color.WHITE); textSize = 17f; maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END
            setPadding(dp(12), 0, dp(12), 0); gravity = Gravity.CENTER_VERTICAL or Gravity.START
        }
        val row = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL; setBackgroundColor(0x99000000.toInt()); setPadding(dp(8), dp(4), dp(8), dp(4))
            addView(button("✕", Lang.t("إغلاق", "Close")) { finish() })
            addView(title, LinearLayout.LayoutParams(0, dp(48), 1f))
            addView(button(Lang.t("السابقة", "Previous"), Lang.t("القناة السابقة", "Previous channel")) { step(-1) })
            addView(button(Lang.t("التالية", "Next"), Lang.t("القناة التالية", "Next channel")) { step(1) })
            addView(button("⤢", Lang.t("ملء أو ملاءمة الصورة", "Fill or fit the picture")) { zoom() })
        }
        bar = row
        message = TextView(this).apply {
            setTextColor(Color.WHITE); textSize = 17f; gravity = Gravity.CENTER; visibility = View.GONE
            setBackgroundColor(0xCC0D1220.toInt()); setPadding(dp(24), dp(16), dp(24), dp(16))
            setOnClickListener { play() }
        }
        root.addView(view, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        root.addView(row, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP))
        root.addView(message, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val i = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            row.setPadding(dp(8) + i.left, dp(4) + i.top, dp(8) + i.right, dp(4))
            insets
        }
        WindowInsetsControllerCompat(window, root).run {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    /** launchMode is singleTop: a second channel replaces the first. onStart follows only if we were hidden. */
    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); if (exo != null) play() }

    override fun onStart() {
        super.onStart()
        if (isFinishing) return
        RadioEngine.get(this).pause()
        val source = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true)
            .setUserAgent(TvSource.USER_AGENT).setConnectTimeoutMs(12_000).setReadTimeoutMs(15_000)
        exo = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(source, formats))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .build().also { it.addListener(listener); view.player = it }
        play()
    }

    /** Leaving the screen frees the connection: many providers allow only one at a time. */
    override fun onStop() {
        super.onStop()
        remember()
        token++
        main.removeCallbacksAndMessages(null)
        if (::view.isInitialized) view.player = null
        exo?.release()
        exo = null
    }

    private val listener = object : Player.Listener {
        override fun onRenderedFirstFrame() { Log.i(TAG, "first frame"); working() }
        override fun onIsPlayingChanged(isPlaying: Boolean) { if (isPlaying) working() }
        override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) { if (vod) finished() else failed(null) } } // live should not end
        override fun onPlayerError(error: PlaybackException) = failed(error)
        override fun onTracksChanged(tracks: Tracks) {
            for ((type, name) in listOf(C.TRACK_TYPE_AUDIO to Lang.t("صوت", "sound"), C.TRACK_TYPE_VIDEO to Lang.t("صورة", "picture")))
                if (tracks.containsType(type) && !tracks.isTypeSupported(type)) {
                    val format = tracks.groups.first { it.type == type }.getTrackFormat(0).sampleMimeType?.substringAfter("/")
                    Toast.makeText(this@TvActivity, Lang.t("هاتفك لا يدعم صيغة $name هذه القناة ($format)", "Your phone does not support this channel’s $name format ($format)"), Toast.LENGTH_LONG).show()
                }
        }
    }

    private fun working() { main.removeCallbacks(slow); played = true; if (!vod) unmarked = split; reconnects = 0; message.visibility = View.GONE }

    private fun play() {
        remember()
        val mine = ++token
        main.removeCallbacks(again); main.removeCallbacks(slow); tries.clear()
        exo?.run { stop(); clearMediaItems() }
        message.visibility = View.GONE
        val channel = queue.getJSONObject(index)
        title.text = channel.optString("name")
        vod = channel.optBoolean("vod")
        position = if (vod) places.getLong(channel.optString("id"), 0) else 0
        playing = channel.optString("id")
        view.setShowFastForwardButton(vod); view.setShowRewindButton(vod)
        view.showController()
        link = 0; played = false; reconnects = 0; secondRound = false
        split = !vod && unmarked; bothWays = vod; playlist = false
        val urls = channel.optJSONArray("urls")
        if (urls != null && urls.length() > 0) { links = List(urls.length()) { urls.getString(it) }; load(); return }
        thread {
            val found = runCatching { TvSource.links(applicationContext, channel.getString("id")) }
            main.post {
                if (mine != token) return@post
                found.onSuccess { links = it; load() }
                    .onFailure { show((it as? TvError)?.message ?: Lang.t("تعذّر فتح القناة.", "Could not open the channel.")) }
            }
        }
    }

    private fun isHls(url: String) = Regex("\\.m3u8?(\\?|$)", RegexOption.IGNORE_CASE).containsMatchIn(url)

    private fun load() {
        val player = exo ?: return
        val url = links.getOrNull(link) ?: return
        val item = MediaItem.Builder().setUri(url)
        // IPTV streams are often joined mid-picture: the first flag lets them start.
        formats.setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES or
            (if (split) DefaultTsPayloadReaderFactory.FLAG_DETECT_ACCESS_UNITS else 0))
        if (playlist || isHls(url)) item.setMimeType(MimeTypes.APPLICATION_M3U8)
        if (vod && player.currentPosition > 0 && played) position = player.currentPosition
        player.setMediaItem(item.build(), if (vod) position else C.TIME_UNSET)
        if (vod) Log.i(TAG, "from ${position / 1000}s")
        player.prepare()
        player.playWhenReady = true
        main.removeCallbacks(slow)
        if (!played) main.postDelayed(slow, if (bothWays) START_TIMEOUT else FIRST_TIMEOUT) // some servers accept the request and then stay silent
    }

    /** A link that has worked is retried a few times; one that never started is skipped. */
    private fun failed(error: PlaybackException?, why: String = "ended") {
        val status = generateSequence(error as Throwable?) { it.cause }.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.responseCode
        // The file type and the reason, never the address: it carries the login.
        val type = links.getOrNull(link)?.substringBefore("?")?.substringAfterLast("/")?.substringAfterLast(".", "")?.take(5) ?: ""
        val reason = status?.toString() ?: error?.errorCodeName?.removePrefix("ERROR_CODE_") ?: why
        Log.w(TAG, "link ${link + 1} of ${links.size}: $type $reason")
        main.removeCallbacks(again); main.removeCallbacks(slow)
        if (played && reconnects < RECONNECTS) { reconnects++; main.postDelayed(again, 1500L * reconnects); return }
        remember()
        // Some providers answer a film's .mkv address with an HLS playlist: open the same link again as one.
        if (!playlist && !played && error?.errorCode == PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED &&
            links.getOrNull(link)?.let { !isHls(it) } == true) { playlist = true; load(); return }
        if (!bothWays && !played && why == "timeout") { bothWays = true; split = !split; load(); return }
        tries.add("$type${if (playlist) " hls" else ""}: $reason")
        playlist = false; played = false; reconnects = 0
        if (++link < links.size) { load(); return }
        link = 0
        // Providers that allow one viewer may still be closing the previous channel: give it one more go.
        if (!secondRound && status != null && status != 404) { secondRound = true; tries.clear(); main.postDelayed(again, 2500); return }
        exo?.stop()
        show(when {
            status == 401 || status == 403 -> Lang.t("المزود رفض التشغيل.", "The provider refused to play this.")
            status == 404 -> Lang.t("غير متاحة الآن لدى المزود.", "Not available from the provider right now.")
            status != null -> Lang.t("المزود أعاد خطأ. ربما الحساب مستخدم على جهاز آخر.", "The provider returned an error. The account may be in use on another device.")
            error?.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
                error?.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> Lang.t("تعذّر الاتصال. تأكد من الإنترنت.", "Could not connect. Check your internet connection.")
            error != null -> Lang.t("تعذّر التشغيل.", "Could not play this.")
            why == "timeout" -> Lang.t("المزود لم يرسل الفيديو.", "The provider did not send the video.")
            else -> Lang.t("توقف البث.", "The stream stopped.")
        } + Lang.t("\nاضغط هنا للمحاولة مرة أخرى\n\u200E", "\nTap here to try again\n") + tries.joinToString("  |  "))
    }

    /** Keeps the place in a movie or episode, unless it is barely started or nearly over. */
    private fun remember() {
        val player = exo ?: return
        if (!vod || !played || playing.isEmpty()) return
        val at = player.currentPosition; val length = player.duration
        val over = length != C.TIME_UNSET && at > length * 95 / 100
        places.edit().run { if (at < 30_000 || over) remove(playing) else putLong(playing, at); apply() }
    }

    /** The end of a movie closes the player; an episode goes on to the next one. */
    private fun finished() {
        Log.i(TAG, "finished")
        places.edit().remove(playing).apply()
        val more = playing.startsWith("ep-") && index < queue.length() - 1
        playing = ""
        if (more) step(1) else finish()
    }

    private fun show(text: String) { message.text = text; message.visibility = View.VISIBLE; view.showController() }

    /** Channel keys on remotes and keyboards. */
    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean = when (keyCode) {
        KeyEvent.KEYCODE_CHANNEL_UP, KeyEvent.KEYCODE_PAGE_UP, KeyEvent.KEYCODE_MEDIA_NEXT -> { step(1); true }
        KeyEvent.KEYCODE_CHANNEL_DOWN, KeyEvent.KEYCODE_PAGE_DOWN, KeyEvent.KEYCODE_MEDIA_PREVIOUS -> { step(-1); true }
        else -> super.onKeyDown(keyCode, event)
    }

    private fun step(by: Int) { val n = queue.length(); index = (index + by + n) % n; play() }

    private fun zoom() {
        view.resizeMode = if (view.resizeMode == AspectRatioFrameLayout.RESIZE_MODE_FIT) AspectRatioFrameLayout.RESIZE_MODE_ZOOM else AspectRatioFrameLayout.RESIZE_MODE_FIT
    }

    private fun button(text: String, label: String, tap: () -> Unit) = TextView(this).apply {
        this.text = text; contentDescription = label; setTextColor(Color.WHITE); textSize = 16f
        gravity = Gravity.CENTER; minWidth = dp(48); minHeight = dp(48); setPadding(dp(12), 0, dp(12), 0)
        isClickable = true; isFocusable = true
        setOnClickListener { view.showController(); tap() }
    }

    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
}

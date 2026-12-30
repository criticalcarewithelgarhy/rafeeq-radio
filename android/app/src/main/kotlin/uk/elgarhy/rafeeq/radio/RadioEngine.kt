package uk.elgarhy.rafeeq.radio

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.ForwardingSimpleBasePlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Metadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.metadata.icy.IcyInfo
import androidx.media3.session.MediaSession
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONArray
import org.json.JSONObject

/**
 * The radio itself: tries each link of a station in turn, reconnects when the network drops,
 * steps through the list for the notification buttons and runs the sleep timer.
 * It reports the same states as js/player.js, so the web screens do not know the difference.
 * Main thread only.
 */
@OptIn(UnstableApi::class)
class RadioEngine private constructor(private val app: Context) {

    companion object {
        private const val CONNECT_TIMEOUT = 12_000L
        private const val STALL_TIMEOUT = 15_000L
        private const val RECONNECTS = 5
        private const val FADE_MS = 30_000L

        private var instance: RadioEngine? = null
        fun get(context: Context) = instance ?: RadioEngine(context.applicationContext).also { instance = it }
        fun release() { instance?.close(); instance = null }
    }

    /** Receives every state change as (state, details). Null while no screen is open. */
    var listener: ((String, JSONObject) -> Unit)? = null

    private val main = Handler(Looper.getMainLooper())
    private var station: JSONObject? = null
    private var queue = JSONArray()
    private var urlIndex = 0
    private var hasPlayed = false
    private var reconnects = 0
    private var state = "idle"
    private var sleepEnds = 0L

    private val exo: ExoPlayer = ExoPlayer.Builder(app)
        .setMediaSourceFactory(DefaultMediaSourceFactory(
            DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setUserAgent("RafeeqRadio/2.0")))
        .setAudioAttributes(AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
        .setHandleAudioBecomingNoisy(true)
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .build()

    /** ExoPlayer can still say "loading" just after a stream failed or ended. The class below crashes the app on that. */
    private val steady = object : ForwardingPlayer(exo) {
        override fun isLoading() = super.isLoading() && playbackState != Player.STATE_IDLE && playbackState != Player.STATE_ENDED
    }

    /** What the notification, lock screen, headset and car see: next and previous mean stations. */
    private val controls = object : ForwardingSimpleBasePlayer(steady) {
        override fun getState(): State = super.getState().let { s ->
            s.buildUpon().setAvailableCommands(s.availableCommands.buildUpon()
                .addAll(COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                .remove(COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM).build()).build()
        }
        override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
            when (seekCommand) {
                COMMAND_SEEK_TO_NEXT, COMMAND_SEEK_TO_NEXT_MEDIA_ITEM -> this@RadioEngine.step(1)
                COMMAND_SEEK_TO_PREVIOUS, COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> this@RadioEngine.step(-1)
            }
            return Futures.immediateVoidFuture()
        }
        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
            // Qualified: a bare pause() here is the player's own and would call this again, forever.
            if (playWhenReady) this@RadioEngine.resume() else this@RadioEngine.pause()
            return Futures.immediateVoidFuture()
        }
        override fun handleStop(): ListenableFuture<*> {
            this@RadioEngine.stop()
            return Futures.immediateVoidFuture()
        }
    }

    val session: MediaSession = MediaSession.Builder(app, controls)
        .setSessionActivity(PendingIntent.getActivity(app, 0, Intent(app, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
        .build()

    val isActive get() = exo.playWhenReady && exo.mediaItemCount > 0

    private val giveUp = Runnable { nextUrl() }
    private val stalled = Runnable { load() }
    private val retry = Runnable { load() }
    private val fade = object : Runnable {
        override fun run() {
            val left = sleepEnds - System.currentTimeMillis()
            if (left > 0) {
                exo.volume = (left.toFloat() / FADE_MS).coerceIn(0f, 1f)
                main.postDelayed(this, 1000)
            } else {
                exo.pause()
                clearSleep()
                emit("sleep", JSONObject().put("minutes", 0).put("fired", true))
            }
        }
    }

    init {
        exo.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (!isPlaying) return
                clearTimers()
                hasPlayed = true
                reconnects = 0
                emit("playing")
            }
            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_BUFFERING && hasPlayed && exo.playWhenReady) {
                    emit("buffering")
                    main.removeCallbacks(stalled)
                    main.postDelayed(stalled, STALL_TIMEOUT)
                }
                if (playbackState == Player.STATE_ENDED) recover() // a live stream should not end
            }
            override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
                if (!playWhenReady && station != null && state != "error" && state != "stopped") { clearTimers(); emit("paused") }
            }
            /** Song titles sent inside the stream. */
            override fun onMetadata(metadata: Metadata) {
                for (i in 0 until metadata.length()) {
                    val title = (metadata[i] as? IcyInfo)?.title ?: continue
                    listener?.invoke("title", JSONObject().put("title", title).put("sleepEnds", sleepEnds))
                }
            }
            override fun onPlayerError(error: PlaybackException) = recover()
        })
    }

    fun play(s: JSONObject, list: JSONArray?) {
        station = s
        if (list != null && list.length() > 0) queue = list
        urlIndex = 0
        begin()
    }

    /** Remembers a station without starting it. */
    fun prime(s: JSONObject) { if (station == null) station = s }

    fun resume() {
        if (station == null || (exo.isPlaying)) return
        if (urlIndex >= urls().length()) urlIndex = 0
        begin() // live radio: reconnect instead of resuming old audio
    }

    fun pause() { clearTimers(); exo.pause() }

    fun stop() {
        clearTimers()
        state = "stopped"
        exo.stop()
        exo.clearMediaItems()
        val s = station
        station = null
        listener?.invoke("stopped", JSONObject().put("station", s ?: JSONObject.NULL))
    }

    fun step(delta: Int) {
        val n = queue.length()
        if (n == 0) return
        val id = station?.optString("id")
        val at = (0 until n).firstOrNull { queue.getJSONObject(it).optString("id") == id } ?: if (delta > 0) -1 else 0
        play(queue.getJSONObject(((at + delta) % n + n) % n), null)
    }

    fun setSleep(minutes: Int) {
        clearSleep()
        if (minutes > 0) {
            sleepEnds = System.currentTimeMillis() + minutes * 60_000L
            main.postDelayed(fade, maxOf(0L, minutes * 60_000L - FADE_MS))
        }
        emit("sleep", JSONObject().put("minutes", minutes))
    }

    fun snapshot(): JSONObject = JSONObject()
        .put("station", station ?: JSONObject.NULL).put("state", state).put("sleepEnds", sleepEnds)

    private fun urls() = station?.optJSONArray("urls") ?: JSONArray()

    private fun begin() {
        hasPlayed = false
        reconnects = 0
        load()
    }

    private fun load() {
        clearTimers()
        val s = station ?: return
        val urls = urls()
        if (urlIndex >= urls.length()) {
            state = "error" // set first, so stopping is not reported as a pause
            exo.stop()
            exo.playWhenReady = false
            emit("error")
            return
        }
        val url = urls.getString(urlIndex)
        emit("connecting", JSONObject().put("attempt", urlIndex + 1).put("of", urls.length()))
        val meta = MediaMetadata.Builder().setTitle(s.optString("name")).setArtist(s.optString("tags"))
            .setStation(s.optString("name")).setMediaType(MediaMetadata.MEDIA_TYPE_RADIO_STATION)
        val logo = s.optString("logo")
        if (logo.startsWith("https://")) meta.setArtworkUri(Uri.parse(logo))
        val item = MediaItem.Builder().setUri(url).setMediaId(s.optString("id")).setMediaMetadata(meta.build())
        if (s.optBoolean("hls") || Regex("\\.m3u8(\\?|$)", RegexOption.IGNORE_CASE).containsMatchIn(url)) item.setMimeType(MimeTypes.APPLICATION_M3U8)
        exo.setMediaItem(item.build())
        exo.prepare()
        exo.playWhenReady = true
        main.postDelayed(giveUp, CONNECT_TIMEOUT)
    }

    private fun nextUrl() {
        if (hasPlayed) { recover(); return }
        urlIndex++
        load()
    }

    /** A link that has worked is retried a few times (tunnels, Wi-Fi to mobile); others are skipped. */
    private fun recover() {
        clearTimers()
        if (!exo.playWhenReady) return
        if (hasPlayed && reconnects < RECONNECTS) {
            reconnects++
            emit("buffering")
            main.postDelayed(retry, 2000L * reconnects)
        } else {
            hasPlayed = false
            urlIndex++
            load()
        }
    }

    private fun clearTimers() { listOf(giveUp, stalled, retry).forEach(main::removeCallbacks) }

    private fun clearSleep() {
        main.removeCallbacks(fade)
        sleepEnds = 0
        exo.volume = 1f
    }

    private fun emit(name: String, info: JSONObject = JSONObject()) {
        if (name != "sleep") state = name
        info.put("station", station ?: JSONObject.NULL)
        info.put("sleepEnds", sleepEnds)
        listener?.invoke(name, info)
    }

    private fun close() {
        clearTimers()
        main.removeCallbacks(fade)
        session.release()
        exo.release()
    }
}

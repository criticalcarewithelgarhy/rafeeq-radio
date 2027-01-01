package uk.elgarhy.rafeeq.radio

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import org.json.JSONObject

/**
 * Rings: plays the station at the phone's alarm volume. If it does not start in time, or stops,
 * the phone's own alarm sound takes over, so the alarm is never silent.
 */
@OptIn(UnstableApi::class)
class AlarmService : Service() {

    companion object {
        const val STOP = "stop"
        const val SNOOZE = "snooze"
        private const val CHANNEL = "alarm"
        private const val NOTE = 7
        private const val STATION_TIMEOUT = 20_000L
        private const val RING_FOR = 60 * 60_000L
        private const val RISE_FOR = 60_000L

        /** The station that is ringing now, or null. The alarm screen follows it. */
        var ringing: JSONObject? = null; private set
        var onStop: (() -> Unit)? = null

        fun act(context: Context, action: String): PendingIntent = PendingIntent.getService(context, action.hashCode(),
            Intent(context, AlarmService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE)
    }

    private val main = Handler(Looper.getMainLooper())
    private var exo: ExoPlayer? = null
    private var bell: MediaPlayer? = null
    private var tone: ToneGenerator? = null
    private var lock: PowerManager.WakeLock? = null
    private var focus: AudioFocusRequest? = null
    private var urls = emptyList<String>()
    private var link = 0
    private val tooSlow = Runnable { ringBell("station too slow") }
    private val enough = Runnable { finish() }
    /** A gentle alarm starts quietly and is at the full alarm volume after a minute. The beeps are always loud. */
    private var loud = 1f
    private var since = 0L
    private val rise = object : Runnable {
        override fun run() {
            loud = (0.05f + (SystemClock.elapsedRealtime() - since) / RISE_FOR.toFloat()).coerceAtMost(1f)
            exo?.volume = loud; bell?.setVolume(loud, loud)
            if (loud < 1f) main.postDelayed(this, 1000) else Log.i(Alarms.TAG, "full volume")
        }
    }
    private val beep = object : Runnable { override fun run() { tone?.startTone(ToneGenerator.TONE_CDMA_ALERT_CALL_GUARD, 900); main.postDelayed(this, 1500) } }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Lang.load(this)
        when (intent?.action) {
            Alarms.RING -> ring(runCatching { JSONObject(intent.getStringExtra("station") ?: "{}") }.getOrDefault(JSONObject()))
            SNOOZE -> { ringing?.let { Alarms.snooze(this, it) }; finish() }
            else -> finish()
        }
        return START_NOT_STICKY
    }

    private fun ring(station: JSONObject) {
        ringing = station
        ServiceCompat.startForeground(this, NOTE, note(station), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0)
        // With the screen on, Android only shows a pop-up. This opens the full screen; it is ignored unless
        // the app is open or may appear on top of others.
        runCatching { startActivity(Intent(this, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        quiet()
        if (lock == null) lock = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rafeeq:alarm").apply { acquire(RING_FOR + 60_000) }
        takeFocus()
        main.postDelayed(enough, RING_FOR)
        val list = station.optJSONArray("urls")
        val file = Alarms.sound(this, station)
        urls = if (file?.exists() == true) listOf(Uri.fromFile(file).toString()) else if (list == null) emptyList() else List(list.length()) { list.getString(it) }
        link = 0
        Log.i(Alarms.TAG, "ringing")
        Adhan.clearNotes(this) // the phone would fold them together and hide the stop button
        loud = 1f
        if (station.optBoolean("gentle")) { since = SystemClock.elapsedRealtime(); main.post(rise); loud = 0.05f; Log.i(Alarms.TAG, "starts quietly") }
        if (urls.isEmpty()) { ringBell(if (file == null) "no station" else "file is gone"); return }
        main.postDelayed(tooSlow, STATION_TIMEOUT)
        exo = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(DefaultDataSource.Factory(this, DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true).setUserAgent("RafeeqRadio/2.0"))))
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_ALARM).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), false)
            .setWakeMode(C.WAKE_MODE_NETWORK).build().also {
                it.volume = loud
                if (file != null) it.repeatMode = Player.REPEAT_MODE_ONE
                it.addListener(object : Player.Listener {
                    override fun onIsPlayingChanged(isPlaying: Boolean) {
                        main.removeCallbacks(tooSlow)
                        if (isPlaying) Log.i(Alarms.TAG, if (file == null) "station plays" else "own file plays") else main.postDelayed(tooSlow, STATION_TIMEOUT)
                    }
                    override fun onPlaybackStateChanged(state: Int) { if (state == Player.STATE_ENDED) nextLink() }
                    override fun onPlayerError(error: PlaybackException) = nextLink()
                })
            }
        load()
    }

    private fun load() {
        val url = urls[link]
        val item = MediaItem.Builder().setUri(url)
        if (ringing?.optBoolean("hls") == true || Regex("\\.m3u8(\\?|$)", RegexOption.IGNORE_CASE).containsMatchIn(url)) item.setMimeType(MimeTypes.APPLICATION_M3U8)
        exo?.run { setMediaItem(item.build()); prepare(); play() }
    }

    private fun nextLink() { if (++link < urls.size) load() else ringBell("station failed") }

    /** The phone's alarm sound; plain beeps if even that cannot be played. */
    private fun ringBell(why: String) {
        Log.i(Alarms.TAG, "alarm sound: $why")
        main.removeCallbacks(tooSlow)
        exo?.release(); exo = null
        val sound = listOf(RingtoneManager.TYPE_ALARM, RingtoneManager.TYPE_RINGTONE).firstNotNullOfOrNull { RingtoneManager.getDefaultUri(it) }
        bell = runCatching {
            MediaPlayer().apply {
                setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build())
                setDataSource(this@AlarmService, sound!!)
                isLooping = true
                setVolume(loud, loud)
                prepare(); start()
            }
        }.onSuccess { Log.i(Alarms.TAG, "alarm sound plays") }.getOrNull()
        if (bell == null) {
            tone = runCatching { ToneGenerator(AudioManager.STREAM_ALARM, 100) }.getOrNull()
            Log.i(Alarms.TAG, "beeps")
            main.post(beep)
        }
    }

    /** Pauses the radio or any other player; it goes on when the alarm stops. */
    @Suppress("DEPRECATION")
    private fun takeFocus() {
        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
        if (Build.VERSION.SDK_INT >= 26) {
            focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).build()).build().also { audio.requestAudioFocus(it) }
        } else audio.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    }

    private fun note(station: JSONObject): android.app.Notification {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(
            NotificationChannel(CHANNEL, Lang.t("المنبه", "Alarm"), NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null) })
        val screen = PendingIntent.getActivity(this, 3, Intent(this, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(Lang.t("المنبه", "Alarm")).setContentText(station.optString("name"))
            .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_MAX).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true).setContentIntent(screen).setFullScreenIntent(screen, true)
            .addAction(0, Lang.t("إيقاف", "Stop"), act(this, STOP)).addAction(0, Lang.t("غفوة ١٠ دقائق", "Snooze 10 min"), act(this, SNOOZE))
            .build()
    }

    private fun quiet() {
        main.removeCallbacksAndMessages(null)
        exo?.release(); exo = null
        runCatching { bell?.release() }; bell = null
        tone?.release(); tone = null
    }

    private fun finish() { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }

    @Suppress("DEPRECATION")
    override fun onDestroy() {
        quiet()
        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
        if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) } else audio.abandonAudioFocus(null)
        lock?.run { if (isHeld) release() }
        ringing = null
        Log.i(Alarms.TAG, "stopped")
        onStop?.invoke()
        super.onDestroy()
    }
}

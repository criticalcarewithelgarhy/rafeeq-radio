package uk.elgarhy.rafeeq.radio

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.VolumeProvider
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.util.Log
import androidx.core.app.AlarmManagerCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * The adhan. js/adhan.js works out the times of the coming weeks and hands them over at every start:
 * { city, calls: [[time in ms, "fajr", 1 = with sound, or 2 and the minutes left: a reminder before it], …], voice: { day, fajr } }, a voice being a file of the site or "own". The next one is set as an exact alarm, but not
 * as an alarm clock: that would keep the alarm sign in the status bar all day.
 */
object Adhan {
    const val CALL = "uk.elgarhy.rafeeq.ADHAN"
    private const val LATE_MS = 5 * 60_000L
    private const val QUIET = "adhan"
    private const val NOTE = "adhan_note"
    const val NOTE_ID = 8
    private const val SOON = "adhan_soon"
    private const val SOON_ID = 9

    private fun plan(context: Context) = Alarms.prefs(context).getString("adhan", null)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: JSONObject()
    private fun calls(context: Context) = (plan(context).optJSONArray("calls") ?: JSONArray()).let { a -> List(a.length()) { a.getJSONArray(it) } }

    fun set(context: Context, plan: JSONObject) {
        Alarms.prefs(context).edit().putString("adhan", plan.toString()).commit()
        schedule(context)
    }

    /** Skips what was called already and what is long past. */
    private fun next(context: Context, now: Long): JSONArray? {
        val done = Alarms.prefs(context).getLong("adhanDone", 0).takeIf { it <= now + 60_000 } ?: 0 // the clock may have been set back
        return calls(context).firstOrNull { it.getLong(0) > done && it.getLong(0) > now - LATE_MS }
    }

    /** The listener's own recording, for "fajr" or for the other prayers ("day"). */
    fun own(context: Context, kind: String) = File(context.filesDir, "adhan-own-${if (kind == "fajr") "fajr" else "day"}")

    /** The chosen recording. One that is missing or broken must not cost the adhan: then the first one is heard. */
    fun open(context: Context, player: MediaPlayer, kind: String, wanted: String?) {
        val asset = { path: String -> context.assets.openFd("www/$path").use { player.setDataSource(it.fileDescriptor, it.startOffset, it.length) }; player.prepare() }
        val voice = wanted ?: plan(context).optJSONObject("voice")?.optString(kind) ?: ""
        val ready = voice.isNotEmpty() && runCatching {
            if (voice == "own") own(context, kind).inputStream().use { player.setDataSource(it.fd); player.prepare() } else asset(voice)
        }.onFailure { Log.w(Alarms.TAG, "adhan voice $voice: $it"); player.reset() }.isSuccess
        if (ready) Log.i(Alarms.TAG, "adhan voice $voice")
        else { player.setAudioAttributes(AdhanService.SOUND); asset(if (kind == "fajr") "data/adhan-fajr.mp3" else "data/adhan.mp3") }
    }

    /** Copies a sound file from the phone to [to]. Returns null, or what is wrong with it. */
    fun keep(context: Context, to: File, from: Uri): String? {
        val part = File(to.parentFile, "${to.name}-part")
        try {
            context.contentResolver.openInputStream(from)!!.use { input -> part.outputStream().use { out ->
                val buffer = ByteArray(65536); var size = 0L
                while (true) { val n = input.read(buffer); if (n < 0) break; size += n; if (size > 40_000_000) return "long"; out.write(buffer, 0, n) }
            } }
            val player = MediaPlayer()
            val length = try { part.inputStream().use { player.setDataSource(it.fd); player.prepare() }; player.duration } finally { player.release() }
            if (length > 10 * 60_000) return "long"
            return if (part.renameTo(to)) null else "bad"
        } catch (e: Exception) { Log.w(Alarms.TAG, "own sound: $e"); return "bad" } finally { part.delete() }
    }

    fun schedule(context: Context) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val call = PendingIntent.getBroadcast(context, 4, Intent(context, AlarmReceiver::class.java).setAction(CALL), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val next = next(context, System.currentTimeMillis())
        val at = next?.getLong(0)
        if (at == null) { manager.cancel(call); return }
        try { AlarmManagerCompat.setExactAndAllowWhileIdle(manager, AlarmManager.RTC_WAKEUP, at, call) }
        catch (e: SecurityException) { AlarmManagerCompat.setAndAllowWhileIdle(manager, AlarmManager.RTC_WAKEUP, at, call) } // exact alarms switched off in the phone's settings
        Log.i(Alarms.TAG, "adhan set for ${(at - System.currentTimeMillis()) / 1000}s from now, at ${at / 1000}${if (next.optInt(2) == 2) " (reminder)" else ""}")
    }

    fun due(context: Context) {
        val now = System.currentTimeMillis() + 1000
        val call = next(context, now)?.takeIf { it.getLong(0) <= now }
        if (call != null) {
            Alarms.prefs(context).edit().putLong("adhanDone", call.getLong(0)).commit()
            val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            val busy = AlarmService.ringing != null || audio.mode != AudioManager.MODE_NORMAL // an alarm or a phone call
            val sound = call.optInt(2) == 1 && !busy && audio.ringerMode == AudioManager.RINGER_MODE_NORMAL
            val name = call.getString(1)
            if (call.optInt(2) == 2) {
                val left = Math.round((call.getLong(0) - now) / 60_000.0).toInt() + call.optInt(3) // less when the phone was off or asleep
                if (left > 0) remind(context, name, left) else Log.i(Alarms.TAG, "too late for a reminder")
                schedule(context); return
            }
            clearNotes(context)
            Log.i(Alarms.TAG, "adhan $name ${if (sound) "with sound" else "as a notification"}")
            Lang.load(context)
            val started = sound && runCatching { ContextCompat.startForegroundService(context, Intent(context, AdhanService::class.java).putExtra("prayer", name)) }
                .onFailure { Log.w(Alarms.TAG, "adhan could not start: ${it.javaClass.simpleName}") }.isSuccess
            if (!started) (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTE_ID, note(context, name, false))
        }
        schedule(context)
    }

    private fun nameOf(prayer: String) = when (prayer) {
        "fajr" -> Lang.t("الفجر", "Fajr"); "duhr" -> Lang.t("الظهر", "Dhuhr"); "asr" -> Lang.t("العصر", "Asr"); "maghrib" -> Lang.t("المغرب", "Maghrib"); else -> Lang.t("العشاء", "Isha")
    }

    /** Takes away the reminder and the note of the last prayer. An adhan that is playing keeps its own: the phone protects it. */
    fun clearNotes(context: Context) = (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).run { cancel(SOON_ID); cancel(NOTE_ID) }

    /** "Asr in 10 minutes". It goes away by itself when the time has come. */
    private fun remind(context: Context, prayer: String, minutes: Int) {
        Lang.load(context)
        Log.i(Alarms.TAG, "reminder: $prayer in $minutes")
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel(SOON, Lang.t("تذكير قبل الصلاة", "Reminder before the prayer"), NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true) })
        val open = PendingIntent.getActivity(context, 5, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        manager.notify(SOON_ID, NotificationCompat.Builder(context, SOON).setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(Lang.t("${nameOf(prayer)} بعد $minutes ${if (minutes > 10) "دقيقة" else "دقائق"}", "${nameOf(prayer)} in $minutes minutes")).setContentText(plan(context).optString("city"))
            .setCategory(NotificationCompat.CATEGORY_REMINDER).setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(open).setAutoCancel(true).setGroup(SOON).setTimeoutAfter(minutes * 60_000L).setDefaults(NotificationCompat.DEFAULT_ALL).build())
    }

    /** With [sound] the adhan itself is heard, so the notification makes none. */
    fun note(context: Context, prayer: String, sound: Boolean, trying: Boolean = false): Notification {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(QUIET, Lang.t("الأذان", "Adhan"), NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null) })
            manager.createNotificationChannel(NotificationChannel(NOTE, Lang.t("إشعار الصلاة", "Prayer notification"), NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true) })
        }
        val name = nameOf(prayer)
        val left = calls(context).count { it.getLong(0) > System.currentTimeMillis() && it.optInt(2) != 2 }
        val text = if (left < 15) Lang.t("افتح رفيق ليستمر الأذان في الأيام القادمة", "Open Rafeeq to keep the adhan going") else plan(context).optString("city")
        val open = PendingIntent.getActivity(context, 5, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(context, if (sound) QUIET else NOTE)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(if (trying) Lang.t("سماع الأذان", "Hearing the adhan") else Lang.t("حان وقت صلاة $name", "Time for $name")).setContentText(if (trying) "" else text)
            .setCategory(NotificationCompat.CATEGORY_REMINDER).setPriority(NotificationCompat.PRIORITY_HIGH).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(open).setAutoCancel(!sound).setOngoing(sound).setTimeoutAfter(30 * 60_000L)
            .apply {
                if (sound) addAction(0, Lang.t("إيقاف", "Stop"), PendingIntent.getService(context, 6, Intent(context, AdhanService::class.java).setAction(AdhanService.STOP), PendingIntent.FLAG_IMMUTABLE))
                else setDefaults(NotificationCompat.DEFAULT_ALL)
            }.build()
    }
}

/** Plays the adhan once at the phone's alarm volume. The radio waits and goes on afterwards. */
class AdhanService : Service() {
    companion object {
        const val STOP = "stop"
        val SOUND: AudioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
        @Volatile var playing = false; private set
    }

    private var player: MediaPlayer? = null
    private var focus: AudioFocusRequest? = null
    private var keys: MediaSession? = null
    private var changed: BroadcastReceiver? = null
    private val lost = AudioManager.OnAudioFocusChangeListener { if (it < 0) stopSelf() } // a phone call, or the alarm

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null || intent.action == STOP) { stopSelf(); return START_NOT_STICKY }
        Lang.load(this)
        val prayer = intent.getStringExtra("prayer") ?: ""
        val trying = intent.getStringExtra("voice")
        ServiceCompat.startForeground(this, Adhan.NOTE_ID, Adhan.note(this, prayer, true, trying != null), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0)
        playing = true
        takeFocus()
        buttonsOff(); keys = if (trying == null) volumeStops() else null // while choosing a voice they set the volume
        player?.release()
        player = runCatching {
            MediaPlayer().apply {
                setAudioAttributes(SOUND)
                setWakeMode(this@AdhanService, PowerManager.PARTIAL_WAKE_LOCK)
                Adhan.open(this@AdhanService, this, if (prayer == "fajr") "fajr" else "day", trying)
                setOnCompletionListener { Log.i(Alarms.TAG, "adhan finished"); stopSelf() }
                setOnErrorListener { _, _, _ -> stopSelf(); true }
                start()
            }
        }.onSuccess { Log.i(Alarms.TAG, "adhan plays") }.onFailure { Log.w(Alarms.TAG, "adhan failed: $it"); stopSelf() }.getOrNull()
        return START_NOT_STICKY
    }

    /**
     * A volume button, or the one of a headset, stops the adhan, as it silences a ringing call; also with the
     * screen off. Android 11 to 15 may keep the buttons from a session that sets its own volume. There they change
     * the alarm volume, which is noticed and put back.
     */
    private fun volumeStops() = runCatching {
        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
        val before = audio.getStreamVolume(AudioManager.STREAM_ALARM)
        changed = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                if (intent.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1) != AudioManager.STREAM_ALARM || audio.getStreamVolume(AudioManager.STREAM_ALARM) == before) return
                Log.i(Alarms.TAG, "adhan: volume button, alarm volume")
                runCatching { audio.setStreamVolume(AudioManager.STREAM_ALARM, before, 0) }
                stopSelf()
            }
        }
        ContextCompat.registerReceiver(this, changed, IntentFilter("android.media.VOLUME_CHANGED_ACTION"), ContextCompat.RECEIVER_NOT_EXPORTED)
        MediaSession(this, "adhan").apply {
            setCallback(object : MediaSession.Callback() { // without a callback Android reports no volume button either
                override fun onMediaButtonEvent(intent: Intent): Boolean { Log.i(Alarms.TAG, "adhan: headset button"); stopSelf(); return true }
            })
            if (Build.VERSION.SDK_INT in 30..35) setPlaybackToLocal(SOUND)
            else setPlaybackToRemote(object : VolumeProvider(VOLUME_CONTROL_RELATIVE, 2, 1) {
                override fun onAdjustVolume(direction: Int) { if (direction != 0) { Log.i(Alarms.TAG, "adhan: volume button"); stopSelf() } }
            })
            setPlaybackState(PlaybackState.Builder().setState(PlaybackState.STATE_PLAYING, 0, 1f).build())
            isActive = true
        }
    }.onFailure { Log.w(Alarms.TAG, "no volume button: $it") }.getOrNull()
    private fun buttonsOff() {
        keys?.release(); keys = null
        changed?.let { runCatching { unregisterReceiver(it) } }; changed = null
    }

    @Suppress("DEPRECATION")
    private fun takeFocus() {
        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
        if (Build.VERSION.SDK_INT >= 26) {
            focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(SOUND).setOnAudioFocusChangeListener(lost).build().also { audio.requestAudioFocus(it) }
        } else audio.requestAudioFocus(lost, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    }

    @Suppress("DEPRECATION")
    override fun onDestroy() {
        playing = false
        runCatching { player?.release() }; player = null
        buttonsOff()
        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
        if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) } else audio.abandonAudioFocus(lost)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        Log.i(Alarms.TAG, "adhan stopped")
        super.onDestroy()
    }
}

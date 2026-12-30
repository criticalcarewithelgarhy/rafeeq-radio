package uk.elgarhy.rafeeq.radio

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.PowerManager
import android.util.Log
import androidx.core.app.AlarmManagerCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * The adhan. js/adhan.js works out the times of the coming weeks and hands them over at every start:
 * { city, calls: [[time in ms, "fajr", 1 = with sound], …] }. The next one is set as an exact alarm, but not
 * as an alarm clock: that would keep the alarm sign in the status bar all day.
 */
object Adhan {
    const val CALL = "uk.elgarhy.rafeeq.ADHAN"
    private const val LATE_MS = 5 * 60_000L
    private const val QUIET = "adhan"
    private const val NOTE = "adhan_note"
    const val NOTE_ID = 8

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

    fun schedule(context: Context) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val call = PendingIntent.getBroadcast(context, 4, Intent(context, AlarmReceiver::class.java).setAction(CALL), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val at = next(context, System.currentTimeMillis())?.getLong(0)
        if (at == null) { manager.cancel(call); return }
        try { AlarmManagerCompat.setExactAndAllowWhileIdle(manager, AlarmManager.RTC_WAKEUP, at, call) }
        catch (e: SecurityException) { AlarmManagerCompat.setAndAllowWhileIdle(manager, AlarmManager.RTC_WAKEUP, at, call) } // exact alarms switched off in the phone's settings
        Log.i(Alarms.TAG, "adhan set for ${(at - System.currentTimeMillis()) / 1000}s from now, at ${at / 1000}")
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
            Log.i(Alarms.TAG, "adhan $name ${if (sound) "with sound" else "as a notification"}")
            Lang.load(context)
            val started = sound && runCatching { ContextCompat.startForegroundService(context, Intent(context, AdhanService::class.java).putExtra("prayer", name)) }
                .onFailure { Log.w(Alarms.TAG, "adhan could not start: ${it.javaClass.simpleName}") }.isSuccess
            if (!started) (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTE_ID, note(context, name, false))
        }
        schedule(context)
    }

    /** With [sound] the adhan itself is heard, so the notification makes none. */
    fun note(context: Context, prayer: String, sound: Boolean): Notification {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) {
            manager.createNotificationChannel(NotificationChannel(QUIET, Lang.t("الأذان", "Adhan"), NotificationManager.IMPORTANCE_HIGH).apply { setSound(null, null) })
            manager.createNotificationChannel(NotificationChannel(NOTE, Lang.t("إشعار الصلاة", "Prayer notification"), NotificationManager.IMPORTANCE_HIGH).apply { enableVibration(true) })
        }
        val name = when (prayer) {
            "fajr" -> Lang.t("الفجر", "Fajr"); "duhr" -> Lang.t("الظهر", "Dhuhr"); "asr" -> Lang.t("العصر", "Asr"); "maghrib" -> Lang.t("المغرب", "Maghrib"); else -> Lang.t("العشاء", "Isha")
        }
        val left = calls(context).count { it.getLong(0) > System.currentTimeMillis() }
        val text = if (left < 15) Lang.t("افتح رفيق ليستمر الأذان في الأيام القادمة", "Open Rafeeq to keep the adhan going") else plan(context).optString("city")
        val open = PendingIntent.getActivity(context, 5, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(context, if (sound) QUIET else NOTE)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(Lang.t("حان وقت صلاة $name", "Time for $name")).setContentText(text)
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
        @Volatile var playing = false; private set
    }

    private var player: MediaPlayer? = null
    private var focus: AudioFocusRequest? = null
    private val lost = AudioManager.OnAudioFocusChangeListener { if (it < 0) stopSelf() } // a phone call, or the alarm
    private val sound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null || intent.action == STOP) { stopSelf(); return START_NOT_STICKY }
        Lang.load(this)
        val prayer = intent.getStringExtra("prayer") ?: ""
        ServiceCompat.startForeground(this, Adhan.NOTE_ID, Adhan.note(this, prayer, true), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0)
        playing = true
        takeFocus()
        player?.release()
        player = runCatching {
            MediaPlayer().apply {
                setAudioAttributes(sound)
                setWakeMode(this@AdhanService, PowerManager.PARTIAL_WAKE_LOCK)
                assets.openFd(if (prayer == "fajr") "www/data/adhan-fajr.mp3" else "www/data/adhan.mp3").use { setDataSource(it.fileDescriptor, it.startOffset, it.length) }
                setOnCompletionListener { Log.i(Alarms.TAG, "adhan finished"); stopSelf() }
                setOnErrorListener { _, _, _ -> stopSelf(); true }
                prepare(); start()
            }
        }.onSuccess { Log.i(Alarms.TAG, "adhan plays") }.onFailure { Log.w(Alarms.TAG, "adhan failed: $it"); stopSelf() }.getOrNull()
        return START_NOT_STICKY
    }

    @Suppress("DEPRECATION")
    private fun takeFocus() {
        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
        if (Build.VERSION.SDK_INT >= 26) {
            focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT).setAudioAttributes(sound).setOnAudioFocusChangeListener(lost).build().also { audio.requestAudioFocus(it) }
        } else audio.requestAudioFocus(lost, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    }

    @Suppress("DEPRECATION")
    override fun onDestroy() {
        playing = false
        runCatching { player?.release() }; player = null
        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
        if (Build.VERSION.SDK_INT >= 26) focus?.let { audio.abandonAudioFocusRequest(it) } else audio.abandonAudioFocus(lost)
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        Log.i(Alarms.TAG, "adhan stopped")
        super.onDestroy()
    }
}

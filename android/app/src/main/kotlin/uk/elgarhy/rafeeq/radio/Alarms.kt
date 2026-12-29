package uk.elgarhy.rafeeq.radio

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.media.AudioManager
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/** The language chosen in the app, for the texts that do not come from the web screens. */
object Lang {
    private fun prefs(c: Context) = Alarms.prefs(c)
    @Volatile private var en = false
    fun load(context: Context) { en = prefs(context).getString("lang", "ar") == "en" }
    fun set(context: Context, lang: String) { prefs(context).edit().putString("lang", lang).apply(); en = lang == "en" }
    val english get() = en
    fun t(ar: String, english: String) = if (en) english else ar
}

/**
 * The radio alarm: { time "07:00", days [0 = Sunday … 6], station }. No days means once.
 * It is handed to the phone's alarm clock, so it rings with the app closed and the phone asleep.
 * Kept in storage that is readable before the first unlock: phones often restart at night.
 */
object Alarms {
    const val TAG = "RafeeqAlarm"
    const val RING = "uk.elgarhy.rafeeq.RING"
    private const val SNOOZE_MINUTES = 10
    private const val LATE_MS = 10 * 60_000L

    fun prefs(context: Context): SharedPreferences {
        val c = if (Build.VERSION.SDK_INT >= 24) context.createDeviceProtectedStorageContext() else context
        return c.getSharedPreferences("alarm", Context.MODE_PRIVATE)
    }

    private fun read(context: Context, key: String) = prefs(context).getString(key, null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    private fun write(context: Context, key: String, value: JSONObject?) = prefs(context).edit().putString(key, value?.toString()).commit()

    fun get(context: Context): JSONObject? = read(context, "alarm")

    fun set(context: Context, alarm: JSONObject) {
        val clean = JSONObject().put("time", alarm.getString("time")).put("days", alarm.optJSONArray("days") ?: JSONArray()).put("station", alarm.optJSONObject("station") ?: JSONObject())
        write(context, "alarm", clean.put("at", next(clean, System.currentTimeMillis())))
        write(context, "snooze", null)
        schedule(context)
    }

    fun cancel(context: Context) { write(context, "alarm", null); write(context, "snooze", null); schedule(context) }

    fun snooze(context: Context, station: JSONObject) {
        write(context, "snooze", JSONObject().put("at", System.currentTimeMillis() + SNOOZE_MINUTES * 60_000L).put("station", station))
        schedule(context)
    }

    /** The next moment after [from] when the alarm's clock time comes round on one of its days. */
    fun next(alarm: JSONObject, from: Long): Long {
        val (h, m) = alarm.getString("time").split(":").map { it.toInt() }
        val days = alarm.getJSONArray("days").let { d -> List(d.length()) { d.getInt(it) } }
        val c = Calendar.getInstance()
        for (i in 0..7) {
            c.timeInMillis = from
            c.add(Calendar.DAY_OF_YEAR, i)
            c.set(Calendar.HOUR_OF_DAY, h); c.set(Calendar.MINUTE, m); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0)
            if (c.timeInMillis > from && (days.isEmpty() || c.get(Calendar.DAY_OF_WEEK) - 1 in days)) return c.timeInMillis
        }
        return from + 24 * 3600_000L
    }

    /**
     * After a restart, an update or a clock change. One that was missed by less than ten minutes keeps its
     * time and so rings right away; an older one for once is dropped.
     */
    fun refresh(context: Context) {
        val now = System.currentTimeMillis()
        fun justMissed(at: Long) = at <= now && now - at < LATE_MS
        get(context)?.let { a ->
            if (justMissed(a.optLong("at"))) return@let
            if (a.getJSONArray("days").length() == 0 && a.optLong("at") <= now) write(context, "alarm", null)
            else write(context, "alarm", a.put("at", next(a, now)))
        }
        read(context, "snooze")?.optLong("at")?.let { if (it <= now && !justMissed(it)) write(context, "snooze", null) }
        schedule(context)
    }

    /** What should ring now. Moves a repeating alarm on to its next day. */
    fun due(context: Context): JSONObject? {
        val now = System.currentTimeMillis() + 1000
        var station: JSONObject? = null
        read(context, "snooze")?.let { if (it.optLong("at") <= now) { station = it.optJSONObject("station"); write(context, "snooze", null) } }
        get(context)?.let { a ->
            if (a.optLong("at") > now) return@let
            station = a.optJSONObject("station")
            write(context, "alarm", if (a.getJSONArray("days").length() == 0) null else a.put("at", next(a, now)))
        }
        schedule(context)
        return station
    }

    private fun schedule(context: Context) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val ring = PendingIntent.getBroadcast(context, 1, Intent(context, AlarmReceiver::class.java).setAction(RING), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val at = listOfNotNull(get(context)?.optLong("at"), read(context, "snooze")?.optLong("at")).minOrNull()
        if (at == null) { manager.cancel(ring); Log.i(TAG, "none set"); return }
        val open = PendingIntent.getActivity(context, 2, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        try { manager.setAlarmClock(AlarmManager.AlarmClockInfo(at, open), ring) }
        catch (e: SecurityException) { manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring) } // exact alarms switched off in the phone's settings
        Log.i(TAG, "set for ${(at - System.currentTimeMillis()) / 1000}s from now")
    }

    fun exact(context: Context) = Build.VERSION.SDK_INT < 31 || (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()

    fun silent(context: Context) = (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).getStreamVolume(AudioManager.STREAM_ALARM) == 0
}

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Alarms.RING) { Alarms.refresh(context); return }
        val station = Alarms.due(context) ?: return
        ContextCompat.startForegroundService(context, Intent(context, AlarmService::class.java).setAction(Alarms.RING).putExtra("station", station.toString()))
    }
}

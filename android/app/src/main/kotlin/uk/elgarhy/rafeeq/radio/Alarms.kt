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
import java.io.File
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
 * The radio alarms: a list of { id, time "07:00", days [0 = Sunday … 6], station, gentle }. No days means once.
 * One before Fajr also has { fajr: minutes, ramadan, times: [its coming moments] }, worked out by js/alarm.js.
 * The next one is handed to the phone's alarm clock, so it rings with the app closed and the phone asleep.
 * Kept in storage that is readable before the first unlock: phones often restart at night.
 */
object Alarms {
    const val TAG = "RafeeqAlarm"
    const val RING = "uk.elgarhy.rafeeq.RING"
    private const val SNOOZE_MINUTES = 10
    private const val LATE_MS = 10 * 60_000L
    private const val NEVER = 9_007_199_254_740_991L // the largest whole number the web screens can read

    private fun once(alarm: JSONObject) = alarm.getJSONArray("days").length() == 0 && !alarm.optBoolean("ramadan")

    private fun early(context: Context) = if (Build.VERSION.SDK_INT >= 24) context.createDeviceProtectedStorageContext() else context
    fun prefs(context: Context): SharedPreferences = early(context).getSharedPreferences("alarm", Context.MODE_PRIVATE)

    /** Sounds from the phone's files: a station with "file", the name of our copy. */
    private const val SOUND = "alarm-sound-"
    private const val KEEP_SOUNDS = 5
    fun newSound(context: Context) = File(early(context).filesDir, SOUND + System.currentTimeMillis())
    fun sound(context: Context, station: JSONObject?) = station?.optString("file")?.takeIf { it.startsWith(SOUND) && '/' !in it }?.let { File(early(context).filesDir, it) }

    /** The newest few stay to choose from, and those in use. Returns the names of all that are kept. */
    fun tidySounds(context: Context): List<String> {
        val used = (list(context).map { it.optJSONObject("station") } + read(context, "snooze")?.optJSONObject("station") + AlarmService.ringing).mapNotNull { sound(context, it)?.name }
        val all = early(context).filesDir.listFiles { f -> f.name.startsWith(SOUND) && !f.name.endsWith("-part") }.orEmpty().sortedByDescending { it.name }
        val (keep, drop) = all.withIndex().partition { (n, f) -> n < KEEP_SOUNDS || f.name in used }
        drop.forEach { it.value.delete() }
        return keep.map { it.value.name }
    }

    private fun read(context: Context, key: String) = prefs(context).getString(key, null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    private fun write(context: Context, key: String, value: JSONObject?) = prefs(context).edit().putString(key, value?.toString()).commit()

    fun list(context: Context): List<JSONObject> {
        val saved = prefs(context).getString("alarms", null)
        if (saved != null) return runCatching { JSONArray(saved).let { a -> List(a.length()) { a.getJSONObject(it) } } }.getOrDefault(emptyList())
        return listOfNotNull(read(context, "alarm")?.put("id", "first")) // saved by a version that had one alarm
    }
    private fun save(context: Context, list: List<JSONObject>) = prefs(context).edit().putString("alarms", JSONArray(list).toString()).remove("alarm").commit()

    /** Replaces the whole list; [keep] = one that is due this moment still rings. A snooze goes on, unless its alarm was taken off the list or none is left. */
    fun set(context: Context, alarms: JSONArray, keep: Boolean = false) {
        val now = System.currentTimeMillis(); val before = list(context)
        val list = List(alarms.length()) { alarms.getJSONObject(it) }.map { a ->
            val clean = JSONObject().put("id", a.getString("id")).put("time", a.getString("time")).put("days", a.optJSONArray("days") ?: JSONArray()).put("station", a.optJSONObject("station") ?: JSONObject()).put("gentle", a.optBoolean("gentle"))
            if (a.optInt("fajr") > 0) clean.put("fajr", a.getInt("fajr")).put("ramadan", a.optBoolean("ramadan")).put("times", a.optJSONArray("times") ?: JSONArray())
            val due = before.firstOrNull { it.optString("id") == a.getString("id") }?.optLong("at")?.takeIf { keep && it <= now && now - it < LATE_MS }
            clean.put("at", due ?: next(clean, now))
        }
        save(context, list)
        val removed = before.map { it.optString("id") } - list.map { it.optString("id") }.toSet()
        if (list.isEmpty() || read(context, "snooze")?.optString("id") in removed) write(context, "snooze", null)
        schedule(context)
    }

    fun snooze(context: Context, station: JSONObject) {
        write(context, "snooze", JSONObject().put("at", System.currentTimeMillis() + SNOOZE_MINUTES * 60_000L).put("station", station).put("id", station.optString("alarmId")))
        schedule(context)
    }

    /** The next moment after [from] when the alarm's clock time comes round on one of its days. */
    fun next(alarm: JSONObject, from: Long): Long {
        val times = alarm.optJSONArray("times")
        if (alarm.optInt("fajr") > 0 && times != null) {
            (0 until times.length()).map { times.getLong(it) }.firstOrNull { it > from }?.let { return it }
            if (alarm.optBoolean("ramadan")) return NEVER // until the app is opened and knows the next one
        }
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
        save(context, list(context).mapNotNull { a ->
            if (justMissed(a.optLong("at"))) a
            else if (once(a) && a.optLong("at") <= now) null
            else a.put("at", next(a, now))
        })
        read(context, "snooze")?.optLong("at")?.let { if (it <= now && !justMissed(it)) write(context, "snooze", null) }
        schedule(context)
    }

    /** What should ring now. Moves a repeating alarm on to its next day. */
    fun due(context: Context): JSONObject? {
        val now = System.currentTimeMillis() + 1000
        var station: JSONObject? = null
        read(context, "snooze")?.let { if (it.optLong("at") <= now) { station = it.optJSONObject("station"); write(context, "snooze", null) } }
        save(context, list(context).mapNotNull { a ->
            if (a.optLong("at") > now) return@mapNotNull a
            station = (a.optJSONObject("station") ?: JSONObject()).put("alarmId", a.optString("id")).put("gentle", a.optBoolean("gentle"))
            if (once(a)) null else a.put("at", next(a, now))
        })
        schedule(context)
        return station
    }

    private fun schedule(context: Context) {
        val manager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val ring = PendingIntent.getBroadcast(context, 1, Intent(context, AlarmReceiver::class.java).setAction(RING), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val at = (list(context).map { it.optLong("at") } + listOfNotNull(read(context, "snooze")?.optLong("at"))).filter { it < NEVER }.minOrNull()
        if (at == null) { manager.cancel(ring); Log.i(TAG, "none set"); return }
        val open = PendingIntent.getActivity(context, 2, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        try { manager.setAlarmClock(AlarmManager.AlarmClockInfo(at, open), ring) }
        catch (e: SecurityException) { manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring) } // exact alarms switched off in the phone's settings
        Log.i(TAG, "set for ${(at - System.currentTimeMillis()) / 1000}s from now, at ${at / 1000}")
    }

    fun exact(context: Context) = Build.VERSION.SDK_INT < 31 || (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()

    fun silent(context: Context) = (context.getSystemService(Context.AUDIO_SERVICE) as AudioManager).getStreamVolume(AudioManager.STREAM_ALARM) == 0
}

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Adhan.CALL) { Adhan.due(context); return }
        if (intent.action != Alarms.RING) { Alarms.refresh(context); Adhan.schedule(context); PrayerWidget.update(context); return }
        val station = Alarms.due(context) ?: return
        context.stopService(Intent(context, AdhanService::class.java))
        ContextCompat.startForegroundService(context, Intent(context, AlarmService::class.java).setAction(Alarms.RING).putExtra("station", station.toString()))
    }
}

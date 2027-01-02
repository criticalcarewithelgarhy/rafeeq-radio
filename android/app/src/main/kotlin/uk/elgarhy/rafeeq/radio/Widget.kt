package uk.elgarhy.rafeeq.radio

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.AlarmManagerCompat
import org.json.JSONObject

/**
 * The next prayer on the home screen, and iftar or imsak in Ramadan. js/ramadan.js hands over the coming weeks:
 * { city, list: [[time in ms, "asr" or "imsak", 1 = iftar or imsak of a fast, "٣:٣٢ م"], …] }.
 */
class PrayerWidget : AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == NEXT) update(context)
    }
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = update(context)
    override fun onDisabled(context: Context) = (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(timer(context))

    companion object {
        private const val NEXT = "uk.elgarhy.rafeeq.WIDGET"
        private fun timer(context: Context) = PendingIntent.getBroadcast(context, 5, Intent(context, PrayerWidget::class.java).setAction(NEXT), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        fun name(context: Context) = ComponentName(context, PrayerWidget::class.java)

        fun set(context: Context, times: String) {
            Alarms.prefs(context).edit().putString("times", times).apply()
            update(context)
        }

        fun update(context: Context) {
            val manager = AppWidgetManager.getInstance(context) ?: return // not on every device
            val ids = manager.getAppWidgetIds(name(context))
            if (ids.isEmpty()) return
            Lang.load(context)
            val now = System.currentTimeMillis()
            val saved = Alarms.prefs(context).getString("times", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
            val city = saved?.optString("city").orEmpty()
            val coming = saved?.optJSONArray("list")?.let { a -> List(a.length()) { a.getJSONArray(it) } }.orEmpty().filter { it.getLong(0) > now }
            val next = coming.firstOrNull()
            val fast = coming.firstOrNull { it.getString(1) == "imsak" || it.getString(1) == "maghrib" }?.takeIf { it.optInt(2) == 1 && it !== next }
            val light = Alarms.prefs(context).getBoolean("light", false)
            val ink = if (light) 0xFF1D2433.toInt() else 0xFFF3EEE2.toInt()
            val gold = if (light) 0xFF8A5A0B.toInt() else 0xFFE6B65C.toInt()

            val v = RemoteViews(context.packageName, R.layout.widget)
            v.setInt(R.id.widget, "setBackgroundResource", if (light) R.drawable.widget_light else R.drawable.widget_dark)
            v.setTextColor(R.id.widget_title, ink); v.setTextColor(R.id.widget_left, gold); v.setTextColor(R.id.widget_fast, gold)
            v.setTextViewText(R.id.widget_title, when {
                next != null -> "$city · ${nameOf(next.getString(1), next.optInt(2) == 1)} ${next.getString(3)}"
                city.isEmpty() -> Lang.t("افتح رفيق واختر مدينة الصلاة", "Open Rafeeq and choose your prayer city")
                else -> Lang.t("افتح رفيق لتحديث المواقيت", "Open Rafeeq to update the times")
            })
            val counts = next != null && Build.VERSION.SDK_INT >= 24
            v.setViewVisibility(R.id.widget_left, if (counts) View.VISIBLE else View.GONE)
            if (next != null && Build.VERSION.SDK_INT >= 24) {
                v.setChronometerCountDown(R.id.widget_left, true)
                v.setChronometer(R.id.widget_left, SystemClock.elapsedRealtime() + next.getLong(0) - now, null, true)
            }
            v.setViewVisibility(R.id.widget_fast, if (fast != null) View.VISIBLE else View.GONE)
            if (fast != null) v.setTextViewText(R.id.widget_fast, "${nameOf(fast.getString(1), true)} ${fast.getString(3)}")
            v.setOnClickPendingIntent(R.id.widget, PendingIntent.getActivity(context, 6, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
            manager.updateAppWidget(ids, v)
            Log.i(Alarms.TAG, "widget: ${next?.getString(1)} then ${fast?.getString(1)}, at ${(next?.getLong(0) ?: 0) / 1000}")

            val clock = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            if (next == null) { clock.cancel(timer(context)); return }
            // A sleeping phone need not wake for this: nobody is looking.
            try { AlarmManagerCompat.setExact(clock, AlarmManager.RTC, next.getLong(0) + 500, timer(context)) }
            catch (e: SecurityException) { clock.set(AlarmManager.RTC, next.getLong(0) + 500, timer(context)) }
        }

        private fun nameOf(key: String, fast: Boolean) = if (key == "imsak") Lang.t("الإمساك", "Imsak") else if (fast) Lang.t("الإفطار", "Iftar") else Adhan.nameOf(key)
    }
}

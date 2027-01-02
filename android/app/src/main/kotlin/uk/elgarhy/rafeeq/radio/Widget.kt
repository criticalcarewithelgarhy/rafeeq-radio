package uk.elgarhy.rafeeq.radio

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.AlarmManagerCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * The next prayer on the home screen, and iftar or imsak in Ramadan. js/ramadan.js hands over the coming weeks:
 * { city, list: [[time in ms, "asr" or "imsak", 1 = iftar or imsak of a fast, "٣:٣٢ م", day as an index of dates], …], dates: ["٣ رمضان ١٤٤٨ هـ", …] }.
 * What fits is shown: the row of the day's five prayers needs a widget of two rows, the picture and the date some width.
 */
class PrayerWidget : AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        if (intent.action == NEXT) update(context)
    }
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = update(context)
    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = update(context)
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
            val all = saved?.optJSONArray("list")?.let { a -> List(a.length()) { a.getJSONArray(it) } }.orEmpty()
            val coming = all.filter { it.getLong(0) > now }
            val next = coming.firstOrNull()
            val fast = coming.firstOrNull { it.getString(1) == "imsak" || it.getString(1) == "maghrib" }?.takeIf { it.optInt(2) == 1 && it !== next }
            val day = if (next == null) emptyList() else all.filter { it.optInt(4, -1) == next.optInt(4, -2) && it.getString(1) != "imsak" }
            // Both dates are those of today. After Isha the next prayer is already tomorrow's.
            val today = all.firstOrNull { sameDay(it.getLong(0), now) } ?: next
            val hijri = today?.let { saved?.optJSONArray("dates")?.optString(it.optInt(4, -1)) }.orEmpty()
            fun date(wide: Boolean) = listOf(dayOf(now, wide), hijri).filter { it.isNotEmpty() }.joinToString(" · ")
            val light = Alarms.prefs(context).getBoolean("light", false)
            val ink = if (light) 0xFF1D2433.toInt() else 0xFFF3EEE2.toInt()
            val soft = if (light) 0xFF5F6472.toInt() else 0xFFA9B0C3.toInt()
            val gold = if (light) 0xFF8A5A0B.toInt() else 0xFFE6B65C.toInt()

            for (id in ids) {
                // Upright, a launcher gives the smaller width and the larger height.
                val size = manager.getAppWidgetOptions(id)
                val width = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 } ?: 250
                val height = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).takeIf { it > 0 } ?: 110
                val v = RemoteViews(context.packageName, if (Lang.english) R.layout.widget_en else R.layout.widget_ar)
                fun show(view: Int, on: Boolean) = v.setViewVisibility(view, if (on) View.VISIBLE else View.GONE)
                v.setInt(R.id.widget, "setBackgroundResource", if (light) R.drawable.widget_light else R.drawable.widget_dark)
                listOf(R.id.w_next).forEach { v.setTextColor(it, ink) }
                listOf(R.id.w_city, R.id.w_at, R.id.w_label).forEach { v.setTextColor(it, soft) }
                listOf(R.id.w_date, R.id.w_left, R.id.w_fast).forEach { v.setTextColor(it, gold) }

                show(R.id.w_head, next != null && height >= 100)
                v.setTextViewText(R.id.w_city, city)
                v.setTextViewText(R.id.w_date, date(width >= 300)); show(R.id.w_date, width >= 200)
                show(R.id.w_icon, width >= 200)
                v.setImageViewResource(R.id.w_icon, when (next?.getString(1)) { "fajr" -> R.drawable.ic_rise; "duhr" -> R.drawable.ic_sun; "asr" -> R.drawable.ic_low; "maghrib" -> R.drawable.ic_set; else -> R.drawable.ic_moon })
                v.setInt(R.id.w_icon, "setColorFilter", gold)
                v.setTextViewText(R.id.w_next, when {
                    next != null -> nameOf(next.getString(1), next.optInt(2) == 1)
                    city.isEmpty() -> Lang.t("اختر مدينة الصلاة", "Choose your city")
                    else -> Lang.t("حدّث المواقيت", "Update the times")
                })
                v.setTextViewText(R.id.w_at, next?.getString(3) ?: Lang.t("اضغط لفتح رفيق", "Tap to open Rafeeq"))

                val counts = next != null && Build.VERSION.SDK_INT >= 24
                show(R.id.w_left, counts); show(R.id.w_label, counts)
                v.setTextViewText(R.id.w_label, Lang.t("متبقٍ", "left"))
                if (next != null && Build.VERSION.SDK_INT >= 24) {
                    v.setChronometerCountDown(R.id.w_left, true)
                    v.setChronometer(R.id.w_left, SystemClock.elapsedRealtime() + next.getLong(0) - now, null, true)
                    v.setTextViewTextSize(R.id.w_left, TypedValue.COMPLEX_UNIT_SP, if (width >= 250) 28f else if (width >= 180) 23f else 18f)
                }

                val row = day.size == 5 && height >= 150 && width >= 200
                show(R.id.w_row, row)
                show(R.id.w_fast, fast != null && height >= (if (row) 180 else 100))
                if (fast != null) v.setTextViewText(R.id.w_fast, "${nameOf(fast.getString(1), true)} ${fast.getString(3)}")
                if (row) {
                    v.setInt(R.id.w_row, "setBackgroundResource", if (light) R.drawable.widget_row_light else R.drawable.widget_row_dark)
                    val cells = listOf(R.id.w_cell0, R.id.w_cell1, R.id.w_cell2, R.id.w_cell3, R.id.w_cell4)
                    val names = listOf(R.id.w_name0, R.id.w_name1, R.id.w_name2, R.id.w_name3, R.id.w_name4)
                    val times = listOf(R.id.w_time0, R.id.w_time1, R.id.w_time2, R.id.w_time3, R.id.w_time4)
                    day.forEachIndexed { i, p ->
                        val on = p === next || next?.getString(1) == "imsak" && i == 0
                        v.setTextViewText(names[i], Adhan.nameOf(p.getString(1)))
                        v.setTextViewText(times[i], p.getString(3).substringBefore(" "))
                        v.setTextColor(names[i], if (on) gold else soft)
                        v.setTextColor(times[i], if (on) gold else if (p.getLong(0) <= now) soft else ink)
                        v.setInt(cells[i], "setBackgroundResource", if (!on) 0 else if (light) R.drawable.widget_on_light else R.drawable.widget_on_dark)
                    }
                }
                v.setOnClickPendingIntent(R.id.widget, PendingIntent.getActivity(context, 6, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
                manager.updateAppWidget(id, v)
                Log.i(Alarms.TAG, "widget size $width x $height${if (row) ", with the day" else ""}")
            }
            Log.i(Alarms.TAG, "widget: ${next?.getString(1)} then ${fast?.getString(1)}, at ${(next?.getLong(0) ?: 0) / 1000}")

            Log.i(Alarms.TAG, "widget date ${date(true)}")

            val clock = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            if (next == null) { clock.cancel(timer(context)); return }
            val midnight = Calendar.getInstance().apply { timeInMillis = now; add(Calendar.DATE, 1); set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
            val moment = minOf(next.getLong(0), midnight) + 500
            // A sleeping phone need not wake for this: nobody is looking.
            try { AlarmManagerCompat.setExact(clock, AlarmManager.RTC, moment, timer(context)) }
            catch (e: SecurityException) { clock.set(AlarmManager.RTC, moment, timer(context)) }
        }

        private fun sameDay(a: Long, b: Long): Boolean { val f = SimpleDateFormat("yyyyMMdd", Locale.US); return f.format(Date(a)) == f.format(Date(b)) }
        /** "السبت ٢ يناير" or "Sat 2 Jan", without the weekday when there is little room. */
        private fun dayOf(at: Long, wide: Boolean): String {
            val text = if (Lang.english) SimpleDateFormat(if (wide) "EEE d MMM" else "d MMM", Locale.ENGLISH).format(Date(at)) else SimpleDateFormat(if (wide) "EEEE d MMMM" else "d MMMM", Locale("ar", "EG")).format(Date(at))
            return if (Lang.english) text else text.map { if (it in '0'..'9') '٠' + (it - '0') else it }.joinToString("")
        }
        private fun nameOf(key: String, fast: Boolean) = if (key == "imsak") Lang.t("الإمساك", "Imsak") else if (fast) Lang.t("الإفطار", "Iftar") else Adhan.nameOf(key)
    }
}

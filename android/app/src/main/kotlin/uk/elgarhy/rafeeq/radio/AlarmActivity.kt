package uk.elgarhy.rafeeq.radio

import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.text.format.DateFormat
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextClock
import android.widget.TextView
import androidx.activity.ComponentActivity

/** The ringing alarm, shown over the lock screen: time, station, stop and snooze. */
class AlarmActivity : ComponentActivity() {

    @Suppress("DEPRECATION")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Lang.load(this)
        if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true) }
        else window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        fun text(value: String, size: Float, color: Int) = TextView(this).apply { text = value; textSize = size; setTextColor(color); gravity = Gravity.CENTER }
        fun button(label: String, back: Int, front: Int, action: String) = text(label, 22f, front).apply {
            background = GradientDrawable().apply { setColor(back); cornerRadius = dp(18).toFloat() }
            isClickable = true; isFocusable = true
            setOnClickListener { isEnabled = false; AlarmService.act(this@AlarmActivity, action).send() }
        }
        val gold = 0xFFE6B65C.toInt()
        setContentView(LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(dp(28), dp(28), dp(28), dp(28))
            setBackgroundColor(0xFF0D1220.toInt())
            layoutDirection = if (Lang.english) View.LAYOUT_DIRECTION_LTR else View.LAYOUT_DIRECTION_RTL
            addView(TextClock(this@AlarmActivity).apply {
                textSize = 68f; setTextColor(Color.WHITE); gravity = Gravity.CENTER
                format12Hour = "h:mm"; format24Hour = "HH:mm"
                contentDescription = DateFormat.getTimeFormat(this@AlarmActivity).format(java.util.Date())
            })
            addView(text(AlarmService.ringing?.optString("name") ?: "", 22f, gold), size(LinearLayout.LayoutParams.WRAP_CONTENT, 8, 48))
            addView(button(Lang.t("إيقاف", "Stop"), gold, 0xFF0D1220.toInt(), AlarmService.STOP), size(dp(76), 0, 16))
            addView(button(Lang.t("غفوة ١٠ دقائق", "Snooze 10 min"), 0xFF1B2338.toInt(), Color.WHITE, AlarmService.SNOOZE), size(dp(76), 0, 0))
        })
    }

    override fun onStart() {
        super.onStart()
        if (AlarmService.ringing == null) { finish(); return }
        AlarmService.onStop = { finish() }
    }

    override fun onDestroy() { if (isFinishing) AlarmService.onStop = null; super.onDestroy() }

    private fun size(height: Int, above: Int, below: Int) = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, height).apply { setMargins(0, dp(above), 0, dp(below)) }
    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
}

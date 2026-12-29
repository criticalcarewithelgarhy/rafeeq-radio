package uk.elgarhy.rafeeq.radio

import android.app.Activity
import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection

/** The edition with TV. The store edition has an empty twin of this file. */
object Edition {
    /** The alarm may open over other apps while the phone is in use. */
    const val ALARM_ON_TOP = true

    /** Answers js/tv.js: ok and the data, or not ok and a message. Runs on a background thread. */
    fun tv(context: Context, action: String, args: String): Pair<Boolean, Any?> =
        try { true to TvSource.handle(context, action, JSONObject(args)) }
        catch (e: TvError) { false to e.message }
        catch (e: Exception) { Log.w("RafeeqTv", "$action: ${e.javaClass.simpleName}"); false to Lang.t("حدث خطأ غير متوقع.", "Something went wrong.") }

    fun playTv(activity: Activity, list: JSONArray, index: Int) = TvActivity.open(activity, list, index)
    fun openLogo(address: String): HttpURLConnection? = TvSource.open(address, 6_000)
}

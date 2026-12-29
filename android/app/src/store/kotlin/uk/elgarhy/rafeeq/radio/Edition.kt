package uk.elgarhy.rafeeq.radio

import android.app.Activity
import android.content.Context
import org.json.JSONArray
import java.net.HttpURLConnection

/** The edition for the app stores: radio only. */
@Suppress("UNUSED_PARAMETER")
object Edition {
    /** Appearing on top of other apps is left out: stores look closely at that permission. */
    const val ALARM_ON_TOP = false

    fun tv(context: Context, action: String, args: String): Pair<Boolean, Any?> = false to ""
    fun playTv(activity: Activity, list: JSONArray, index: Int) {}
    fun openLogo(address: String): HttpURLConnection? = null
}

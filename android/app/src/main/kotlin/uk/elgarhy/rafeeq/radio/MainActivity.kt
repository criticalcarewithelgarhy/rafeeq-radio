package uk.elgarhy.rafeeq.radio

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationManager
import android.content.ComponentName
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.view.ViewGroup
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.webkit.WebViewAssetLoader
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.ObjectInputStream
import java.util.concurrent.Executors

/** Shows the website's screens from the APK and connects them to [RadioEngine]. */
class MainActivity : ComponentActivity() {

    private companion object {
        const val HOME = "https://appassets.androidplatform.net/"
        const val LOGO = HOME + "logo?"
    }

    private lateinit var web: WebView
    private lateinit var controller: ListenableFuture<MediaController>
    private val background = Executors.newCachedThreadPool()
    private var engineListener: ((String, JSONObject) -> Unit)? = null
    private var pendingLocation: Pair<String, GeolocationPermissions.Callback>? = null

    private val askLocation = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pendingLocation?.let { (origin, callback) -> callback.invoke(origin, granted, false) }
        pendingLocation = null
    }

    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { askNext() }

    /** An adhan from the phone's own files. Which one it is for is kept in case the phone closes this screen meanwhile. */
    private val pickAdhan = registerForActivityResult(ActivityResultContracts.GetContent()) { file ->
        val kind = Alarms.prefs(this).getString("adhanPick", "day") ?: "day"
        if (file != null) background.execute {
            val wrong = Adhan.keep(applicationContext, Adhan.own(applicationContext, kind), file)
            tell("RafeeqAdhanPicked", kind, if (wrong == null) nameOf(file) else "", wrong ?: "")
        }
    }

    /** A sound for the alarm from the phone's own files. */
    private val pickAlarm = registerForActivityResult(ActivityResultContracts.GetContent()) { file ->
        if (file != null) background.execute {
            val copy = Alarms.newSound(applicationContext)
            val wrong = Adhan.keep(applicationContext, copy, file)
            tell("RafeeqAlarmPicked", copy.name, if (wrong == null) nameOf(file) else "", wrong ?: "")
        }
    }

    private fun nameOf(file: Uri) = runCatching { contentResolver.query(file, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } }.getOrNull()?.substringBeforeLast('.') ?: ""
    private fun tell(what: String, vararg values: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript("window.$what&&$what(${values.joinToString(",") { JSONObject.quote(it) }})", null) }
    private fun pickSound(picker: ActivityResultLauncher<String>) {
        runCatching { picker.launch("audio/*") }.onFailure { Toast.makeText(this, Lang.t("لا يوجد تطبيق ملفات في هاتفك", "Your phone has no files app"), Toast.LENGTH_LONG).show() }
    }

    /** Settings pages the alarm still needs, opened one after another as the listener comes back from each. */
    private val asks = ArrayDeque<() -> Boolean>()
    private var away = false
    private fun askNext() { while (asks.isNotEmpty()) if (asks.removeFirst()()) return }

    /** [screen]: also what the ringing alarm needs to cover the screen. */
    private fun askForAlarm(screen: Boolean) {
        asks.clear()
        asks += { !Alarms.exact(this) && openSettings(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Lang.t("اسمح لرفيق بالمنبهات ليرن في موعده", "Allow alarms for Rafeeq so it rings on time")) }
        if (screen && !Alarms.prefs(this).getBoolean("askedFullScreen", false)) { // asked only once: the alarm rings without them too
            Alarms.prefs(this).edit().putBoolean("askedFullScreen", true).apply()
            val why = Lang.t("فعّل رفيق ليظهر المنبه بملء الشاشة", "Turn on Rafeeq to show the alarm full screen")
            asks += { Build.VERSION.SDK_INT >= 34 && !getSystemService(NotificationManager::class.java).canUseFullScreenIntent() && openSettings(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, why) }
            asks += { Edition.ALARM_ON_TOP && Build.VERSION.SDK_INT >= 29 && !Settings.canDrawOverlays(this) && openSettings(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, why) }
        }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS) // for the stop and snooze buttons
        else askNext()
    }

    private fun openSettings(page: String, why: String) = runCatching {
        startActivity(Intent(page, Uri.parse("package:$packageName")))
        Toast.makeText(this, why, Toast.LENGTH_LONG).show()
    }.isSuccess

    /** Hides the phone's own bars; a swipe from the edge shows them for a moment. */
    private var fullScreen = false
    private fun showBars() = WindowInsetsControllerCompat(window, web).run {
        systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (fullScreen) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
    }
    /** Some phones bring the bars back after another window was on top. */
    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus && fullScreen) showBars() }

    /** Dark or light, as chosen in js/theme.js: what surrounds the page follows it. */
    private fun applyLook() {
        val light = Alarms.prefs(this).getBoolean("light", false)
        val color = if (light) 0xFFF6F3EC.toInt() else ContextCompat.getColor(this, R.color.launch_background)
        (web.parent as? ViewGroup)?.setBackgroundColor(color)
        web.setBackgroundColor(color)
        @Suppress("DEPRECATION") run {
            window.statusBarColor = color
            if (Build.VERSION.SDK_INT >= 26) window.navigationBarColor = color // older phones cannot darken its buttons
        }
        WindowInsetsControllerCompat(window, web).run { isAppearanceLightStatusBars = light; isAppearanceLightNavigationBars = light }
    }
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        web.evaluateJavascript("window.RafeeqLook&&RafeeqLook()", null)
    }

    override fun onStop() { super.onStop(); away = true }
    override fun onResume() { super.onResume(); if (away) { away = false; askNext() } }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Lang.load(this)

        // Binding the service keeps it alive while the app is open and lets it post the notification.
        controller = MediaController.Builder(this, SessionToken(this, ComponentName(this, RadioService::class.java))).buildAsync()

        web = WebView(this)
        val root = FrameLayout(this)
        root.addView(web, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val i = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }

        val files = WebViewAssetLoader.AssetsPathHandler(this)
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/") { path -> files.handle("www/" + path.ifEmpty { "index.html" }) }
            .build()

        applyLook()
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.textZoom = 100 // the app has its own font size control
        web.settings.allowFileAccess = false
        web.addJavascriptInterface(Bridge(), "RafeeqNative")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                if (request.url.toString().startsWith(LOGO)) logo(request.url.getQueryParameter("u") ?: "") else loader.shouldInterceptRequest(request.url)

            /** Only our own page may run here: it can reach the native player. */
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.toString().startsWith(HOME)) return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                val permission = Manifest.permission.ACCESS_COARSE_LOCATION
                when {
                    !origin.startsWith(HOME.trimEnd('/')) -> callback.invoke(origin, false, false)
                    ContextCompat.checkSelfPermission(this@MainActivity, permission) == PackageManager.PERMISSION_GRANTED ->
                        callback.invoke(origin, true, false)
                    else -> { pendingLocation = origin to callback; askLocation.launch(permission) }
                }
            }
        }

        val listener = { name: String, info: JSONObject ->
            web.evaluateJavascript("window.RafeeqPlayerEvent&&RafeeqPlayerEvent(${JSONObject.quote(name)},$info)", null)
        }
        engineListener = listener
        RadioEngine.get(this).listener = listener

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("!!(window.RafeeqBack&&RafeeqBack())") { if (it != "true") moveTaskToBack(true) }
            }
        })

        web.loadUrl(HOME + "index.html")
    }

    /** Channel logos that only exist on http://, which an https page may not load by itself. */
    private fun logo(address: String): WebResourceResponse {
        val none = WebResourceResponse("text/plain", null, 404, "Not found", null, ByteArrayInputStream(ByteArray(0)))
        if (!address.startsWith("http://")) return none
        return runCatching {
            val c = Edition.openLogo(address) ?: return none
            val type = c.contentType?.substringBefore(";")?.trim() ?: ""
            if (c.responseCode == 200 && type.startsWith("image/")) WebResourceResponse(type, null, c.inputStream) else { c.disconnect(); none }
        }.getOrDefault(none)
    }

    /** Without the notification permission this is the only way to reach the stop button. */
    override fun onStart() {
        super.onStart()
        if (AlarmService.ringing != null) startActivity(Intent(this, AlarmActivity::class.java))
    }

    override fun onDestroy() {
        background.shutdown()
        RadioEngine.get(this).run { if (listener === engineListener) listener = null } // a newer screen may have taken over
        MediaController.releaseFuture(controller)
        web.destroy()
        super.onDestroy()
    }

    /** Called from js/player-native.js, on a background thread. */
    private inner class Bridge {
        private fun engine(block: RadioEngine.() -> Unit) = runOnUiThread { if (!isDestroyed) RadioEngine.get(this@MainActivity).block() }

        @JavascriptInterface fun play(station: String, list: String) {
            val s = JSONObject(station); val q = JSONArray(list)
            engine { play(s, q) }
        }
        @JavascriptInterface fun prime(station: String) { val s = JSONObject(station); engine { prime(s) } }
        @JavascriptInterface fun clock24() = android.text.format.DateFormat.is24HourFormat(this@MainActivity)
        @JavascriptInterface fun fullScreen(on: Boolean) = runOnUiThread { if (!isDestroyed && on != fullScreen) { fullScreen = on; showBars() } }
        @JavascriptInterface fun darkPhone() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        @JavascriptInterface fun setLook(light: Boolean) {
            Alarms.prefs(applicationContext).edit().putBoolean("light", light).apply()
            PrayerWidget.update(applicationContext)
            runOnUiThread { if (!isDestroyed) applyLook() }
        }
        @JavascriptInterface fun setLang(lang: String) = Lang.set(applicationContext, lang)
        @JavascriptInterface fun getAlarms(): String = JSONArray(Alarms.list(applicationContext)).toString()
        @JavascriptInterface fun setAlarms(alarms: String): String {
            val list = JSONArray(alarms)
            val more = list.length() > 0 && list.length() >= Alarms.list(applicationContext).size // not when one is deleted
            Alarms.set(applicationContext, list)
            return ready(more, true)
        }
        /** The same alarms with new times before Fajr: nothing to ask. */
        @JavascriptInterface fun refreshAlarms(alarms: String) = Alarms.set(applicationContext, JSONArray(alarms), true)
        @JavascriptInterface fun setTimes(times: String) = PrayerWidget.set(applicationContext, times)
        @JavascriptInterface fun canAddWidget() = Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(this@MainActivity)?.isRequestPinAppWidgetSupported == true
        @JavascriptInterface fun addWidget() = runOnUiThread { if (Build.VERSION.SDK_INT >= 26) AppWidgetManager.getInstance(this@MainActivity)?.requestPinAppWidget(PrayerWidget.name(this@MainActivity), null, null) }
        /** The times of the coming weeks, see [Adhan]. [ask]: the listener has just turned it on. */
        @JavascriptInterface fun setAdhan(plan: String, ask: Boolean): String {
            Adhan.set(applicationContext, JSONObject(plan))
            return ready(ask, false)
        }
        @JavascriptInterface fun adhanPlaying() = AdhanService.playing
        @JavascriptInterface fun stopAdhan() { stopService(Intent(applicationContext, AdhanService::class.java)) }
        @JavascriptInterface fun pickAdhan(kind: String) = runOnUiThread {
            Alarms.prefs(this@MainActivity).edit().putString("adhanPick", kind).apply()
            pickSound(pickAdhan)
        }
        @JavascriptInterface fun pickAlarm() = runOnUiThread { pickSound(pickAlarm) }
        /** The stored sounds there are, after clearing out the old ones. */
        @JavascriptInterface fun alarmSounds(): String = JSONArray(Alarms.tidySounds(applicationContext)).toString()
        /** Plays one recording at the alarm volume, as at prayer time. */
        @JavascriptInterface fun hearAdhan(kind: String, voice: String) {
            ContextCompat.startForegroundService(applicationContext, Intent(applicationContext, AdhanService::class.java).putExtra("prayer", if (kind == "fajr") "fajr" else "duhr").putExtra("voice", voice))
        }
        private fun ready(ask: Boolean, screen: Boolean): String {
            if (ask) runOnUiThread { if (!isDestroyed) askForAlarm(screen) }
            return JSONObject().put("silent", Alarms.silent(applicationContext)).put("exact", Alarms.exact(applicationContext)).toString()
        }
        @JavascriptInterface fun resume() = engine { resume() }
        @JavascriptInterface fun pause() = engine { pause() }
        @JavascriptInterface fun stop() = engine { stop() }
        @JavascriptInterface fun setSleep(minutes: Int) = engine { setSleep(minutes) }
        /** Asks for the current state; the answer arrives through RafeeqPlayerState. */
        @JavascriptInterface fun sync() = engine {
            web.evaluateJavascript("window.RafeeqPlayerState&&RafeeqPlayerState(${snapshot()})", null)
        }
        /** TV lists: the answer arrives through RafeeqTvReply(id, ok, data or message). See [Edition]. */
        @JavascriptInterface fun tv(id: Int, action: String, args: String) {
            background.execute {
                val (ok, data) = Edition.tv(applicationContext, action, args)
                val value = if (data is String) JSONObject.quote(data) else data.toString()
                runOnUiThread { if (!isDestroyed) web.evaluateJavascript("window.RafeeqTvReply&&RafeeqTvReply($id,$ok,$value)", null) }
            }
        }
        @JavascriptInterface fun playTv(list: String, index: Int) { val q = JSONArray(list); runOnUiThread { Edition.playTv(this@MainActivity, q, index) } }
        @JavascriptInterface fun share(title: String, text: String) = runOnUiThread {
            val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, title).putExtra(Intent.EXTRA_TEXT, text)
            startActivity(Intent.createChooser(send, title))
        }
        /** Favorites and recent stations saved by version 1 (Flutter), or "" if there are none. */
        @JavascriptInterface fun oldData(): String {
            val prefs = getSharedPreferences("FlutterSharedPreferences", Context.MODE_PRIVATE)
            val out = JSONObject()
            for (key in listOf("favorites", "recent")) {
                val list = runCatching { flutterList(prefs.getString("flutter.rafeeq.$key", null)) }.getOrNull() ?: continue
                out.put(key, JSONArray(list.mapNotNull { runCatching { JSONObject(it) }.getOrNull() }))
            }
            return if (out.length() == 0) "" else out.toString()
        }
    }

    /** Flutter stores string lists as a marker followed by "!" + JSON (newer) or a serialized Java list (older). */
    private fun flutterList(raw: String?): List<String>? {
        val marker = "VGhpcyBpcyB0aGUgcHJlZml4IGZvciBhIGxpc3Qu"
        if (raw == null || !raw.startsWith(marker)) return null
        val body = raw.substring(marker.length)
        if (body.startsWith("!")) return JSONArray(body.substring(1)).let { a -> List(a.length()) { a.getString(it) } }
        return ObjectInputStream(ByteArrayInputStream(Base64.decode(body, 0))).use { (it.readObject() as List<*>).filterIsInstance<String>() }
    }
}

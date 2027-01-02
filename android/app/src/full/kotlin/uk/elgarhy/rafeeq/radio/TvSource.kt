package uk.elgarhy.rafeeq.radio

import android.content.Context
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.JsonReader
import android.util.JsonToken
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.SSLException

/** A problem the user can act on; the message is shown on screen as it is. */
class TvError(message: String) : Exception(message)

/**
 * TV channel lists: the user's own provider (Xtream Codes or an M3U link) and the free lists.
 * The provider is contacted straight from the phone. Its login is kept encrypted here and is
 * never handed to the web screens, which only see channel names and ids.
 * Every method may block: call from a background thread.
 */
object TvSource {
    const val USER_AGENT = "Rafeeq/3.0 (Android)"
    private const val FREE = "https://rafeeq.elgarhy.uk/feeds/"
    private const val LIST_AGE = 3 * 3600_000L
    private const val KEY_ALIAS = "rafeeq.tv"

    /** The three shelves of a provider. Ids start with the prefix: xt live, vo movie, se series, ep episode, m3 from an M3U link. */
    private val KINDS = listOf("live", "movie", "series")
    private val NONE get() = mapOf("live" to Lang.t("المزود لم يرسل أي قنوات.", "The provider sent no channels."), "movie" to Lang.t("لا توجد أفلام لدى مزودك.", "Your provider has no movies."), "series" to Lang.t("لا توجد مسلسلات لدى مزودك.", "Your provider has no series."))

    private class Channel(val id: String, val name: String, val logo: String, val cat: String, val url: String) {
        val search = name.lowercase()
    }
    private class Lists(val key: String, val at: Long, val cats: List<Pair<String, String>>, val channels: List<Channel>)

    private val lists = HashMap<String, Lists>()
    private val direct = java.util.concurrent.ConcurrentHashMap<String, String>() // own addresses some providers give for episodes

    /* ---------- called from the web screens ---------- */

    fun handle(context: Context, action: String, args: JSONObject): Any = when (action) {
        "status" -> status(load(context))
        "save" -> save(context, args)
        "account" -> account(context)
        "remove" -> { store(context, null); JSONObject().put("has", false) }
        "categories" -> categories(context, args.optString("kind", "live"), args.optBoolean("refresh"))
        "channels" -> channels(context, args)
        "episodes" -> episodes(context, args.optString("id"))
        "free" -> free(context, args.optBoolean("refresh"))
        else -> throw TvError(Lang.t("طلب غير معروف", "Unknown request"))
    }

    private fun status(s: JSONObject?): JSONObject {
        val out = JSONObject().put("has", s != null)
        if (s != null) out.put("type", s.getString("type")).put("expires", s.optLong("expires"))
            .put("host", Uri.parse(s.optString("server").ifEmpty { s.optString("url") }).host ?: "")
        return out
    }

    /** Asks the provider how the account stands now: expiry, status and how many devices are watching. */
    private fun account(context: Context): JSONObject {
        val s = load(context) ?: throw TvError(Lang.t("أضف مصدر قنواتك أولاً.", "Add your channel source first."))
        if (s.getString("type") != "xtream") throw TvError(Lang.t("رابط M3U لا يعطي معلومات الاشتراك.", "An M3U link has no subscription details."))
        val info = get(api(s, null)) { body ->
            try { JSONObject(body.reader().readText()).optJSONObject("user_info") } catch (e: JSONException) { null }
        } ?: throw TvError(Lang.t("المزود لم يرسل معلومات الاشتراك.", "The provider sent no subscription details."))
        fun text(k: String) = if (info.isNull(k)) "" else info.optString(k)
        return JSONObject().put("expires", text("exp_date").toLongOrNull() ?: 0L).put("status", text("status"))
            .put("active", text("active_cons")).put("max", text("max_connections"))
    }

    private fun save(context: Context, args: JSONObject): JSONObject {
        val s = JSONObject().put("type", args.optString("type"))
        if (args.optString("type") == "xtream") {
            val server = address(args.optString("server")).trimEnd('/')
            val user = args.optString("username").trim()
            val pass = args.optString("password").trim()
            if (user.isEmpty() || pass.isEmpty()) throw TvError(Lang.t("اكتب اسم المستخدم وكلمة المرور.", "Enter the username and password."))
            s.put("server", server).put("username", user).put("password", pass)
            val info = get(api(s, null)) { body ->
                try { JSONObject(body.reader().readText()).optJSONObject("user_info") } catch (e: JSONException) { null }
            } ?: throw TvError(Lang.t("هذا العنوان لا يرد كخادم Xtream Codes. راجع العنوان.", "This address does not answer as an Xtream Codes server. Check the address."))
            if (info.optString("auth", "1") == "0") throw TvError(Lang.t("المزود رفض اسم المستخدم أو كلمة المرور.", "The provider refused the username or password."))
            val state = info.optString("status")
            if (state.equals("Expired", true)) throw TvError(Lang.t("انتهى اشتراكك لدى المزود.", "Your subscription has expired."))
            if (state.equals("Banned", true) || state.equals("Disabled", true)) throw TvError(Lang.t("المزود أوقف هذا الحساب.", "The provider has stopped this account."))
            s.put("expires", info.optString("exp_date").toLongOrNull() ?: 0L)
        } else {
            s.put("url", address(args.optString("url")))
            if (fetchM3u(s).values.all { it.channels.isEmpty() }) throw TvError(Lang.t("هذا الرابط ليس قائمة قنوات M3U.", "This link is not an M3U channel list."))
        }
        store(context, s)
        return status(s)
    }

    private fun address(raw: String): String {
        var a = raw.trim()
        if (a.isEmpty()) throw TvError(Lang.t("اكتب عنوان الخادم.", "Enter the server address."))
        if (!a.contains("://")) a = "http://$a"
        val u = Uri.parse(a)
        if (u.scheme?.lowercase() !in listOf("http", "https") || u.host.isNullOrEmpty()) throw TvError(Lang.t("العنوان غير صحيح. يجب أن يبدأ بـ http:// أو https://", "That address is not valid. It must start with http:// or https://"))
        return a
    }

    private fun categories(context: Context, kind: String, refresh: Boolean): JSONObject {
        val l = lists(context, kind, refresh)
        val counts = l.channels.groupingBy { it.cat }.eachCount()
        val out = JSONArray()
        for ((id, name) in l.cats) counts[id]?.let { out.put(JSONObject().put("id", id).put("name", name).put("count", it)) }
        val named = l.cats.mapTo(HashSet()) { it.first }
        val rest = counts.filterKeys { it !in named }
        if (rest.isNotEmpty()) out.put(JSONObject().put("id", "").put("name", Lang.t("أخرى", "Other")).put("count", rest.values.sum()))
        return JSONObject().put("items", out).put("total", l.channels.size)
    }

    /** One page of a category, or of a search through everything. */
    private fun channels(context: Context, args: JSONObject): JSONObject {
        val kind = args.optString("kind", "live")
        val l = lists(context, kind, false)
        val words = args.optString("q").lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val cat = args.optString("cat")
        val named = l.cats.mapTo(HashSet()) { it.first }
        val hits = when {
            !args.has("cat") -> l.channels
            cat.isEmpty() -> l.channels.filter { it.cat !in named }
            else -> l.channels.filter { it.cat == cat }
        }.filter { c -> words.all { c.search.contains(it) } }
        val offset = args.optInt("offset"); val limit = args.optInt("limit", 60)
        val out = JSONArray()
        hits.drop(offset).take(limit).forEach { out.put(JSONObject().put("id", it.id).put("name", it.name).put("logo", it.logo).put("vod", kind != "live")) }
        return JSONObject().put("items", out).put("total", hits.size)
    }

    /** Every episode of a series, by season. */
    private fun episodes(context: Context, id: String): JSONObject {
        val s = load(context) ?: throw TvError(Lang.t("أضف مصدر قنواتك أولاً.", "Add your channel source first."))
        val info = get(api(s, "get_series_info&series_id=" + Uri.encode(id.removePrefix("se-")))) { body ->
            try { JSONObject(body.reader().readText()) } catch (e: JSONException) { throw TvError(Lang.t("المزود لم يرسل حلقات هذا المسلسل.", "The provider sent no episodes for this series.")) }
        }
        // Seasons come as {"1": [...]} from most providers and as [[...]] from some.
        val groups = ArrayList<Pair<Int?, JSONArray>>()
        info.optJSONObject("episodes")?.let { o -> o.keys().forEach { k -> o.optJSONArray(k)?.let { groups.add(k.toIntOrNull() to it) } } }
        info.optJSONArray("episodes")?.let { a -> for (i in 0 until a.length()) a.optJSONArray(i)?.let { groups.add(null to it) } }
        val seasons = java.util.TreeMap<Int, ArrayList<Pair<Int, JSONObject>>>()
        for ((key, list) in groups) for (i in 0 until list.length()) {
            val e = list.optJSONObject(i) ?: continue
            val eid = e.optString("id"); if (eid.isEmpty()) continue
            val season = key ?: e.optInt("season", 1); val number = e.optInt("episode_num", i + 1)
            val ext = e.optString("container_extension").ifEmpty { "mp4" }
            web(e.optString("direct_source"))?.let { direct["ep-$eid.$ext"] = it }
            seasons.getOrPut(season) { ArrayList() }.add(number to JSONObject().put("id", "ep-$eid.$ext").put("number", number)
                .put("title", if (e.isNull("title")) "" else e.optString("title")).put("logo", e.optJSONObject("info")?.optString("movie_image") ?: ""))
        }
        if (seasons.isEmpty()) throw TvError(Lang.t("لا توجد حلقات متاحة لهذا المسلسل.", "No episodes are available for this series."))
        val out = JSONArray()
        for ((n, list) in seasons) out.put(JSONObject().put("season", n).put("items", JSONArray(list.sortedBy { it.first }.map { it.second })))
        return JSONObject().put("seasons", out)
    }

    /** The free channels, checked every four hours by server/tvworld.py. The last good copy is kept for when it is down. */
    private fun free(context: Context, refresh: Boolean): JSONObject {
        val file = File(context.filesDir, "tv-free.json")
        if (!refresh && file.exists() && System.currentTimeMillis() - file.lastModified() < LIST_AGE)
            runCatching { return JSONObject(file.readText()) }
        try {
            val main = get(FREE + "tv-main.json") { JSONArray(it.reader().readText()) }
            val more = get(FREE + "tv-arabic.json") { JSONObject(it.reader().readText()).getJSONArray("channels") }
            val out = JSONObject().put("main", main).put("more", more)
            val part = File(context.filesDir, "tv-free.part")
            part.writeText(out.toString()); part.renameTo(file)
            return out
        } catch (e: Exception) {
            if (e !is TvError && e !is JSONException && e !is IOException) throw e
            runCatching { return JSONObject(file.readText()) }
            throw if (e is TvError) e else TvError(Lang.t("تعذّر تحميل القنوات المجانية الآن.", "Could not load the free channels."))
        }
    }

    /** Links for one of the user's own channels, in the order to try them. */
    fun links(context: Context, id: String): List<String> {
        val s = load(context) ?: throw TvError(Lang.t("أضف مصدر قنواتك أولاً.", "Add your channel source first."))
        if (s.getString("type") == "xtream") {
            fun at(folder: String) = "${s.getString("server")}/$folder/${Uri.encode(s.getString("username"))}/${Uri.encode(s.getString("password"))}/${Uri.encode(id.drop(3))}"
            when (id.take(3)) {
                "xt-" -> return listOf(at("live") + ".ts", at("live") + ".m3u8")
                // These ids carry the file type (123.mkv). Some providers only serve the mp4 or HLS form of a film.
                "vo-", "ep-" -> {
                    val main = at(if (id.startsWith("vo-")) "movie" else "series"); val base = main.substringBeforeLast(".")
                    val own = direct[id] ?: synchronized(this) { lists["movie"]?.channels?.firstOrNull { it.id == id }?.url?.ifEmpty { null } }
                    return listOfNotNull(main, own, "$base.mp4", if (main.endsWith(".mp4")) "$base.mkv" else null, "$base.m3u8").distinct()
                }
            }
            throw TvError(Lang.t("هذه القناة لم تعد في مصدر قنواتك.", "This channel is no longer in your source."))
        }
        return KINDS.flatMap { k -> runCatching { lists(context, k, false).channels }.getOrDefault(emptyList()) }.filter { it.id == id }.map { it.url }.ifEmpty { throw TvError(Lang.t("هذه القناة لم تعد في مصدر قنواتك.", "This channel is no longer in your source.")) }
    }

    private fun web(address: String?) = address?.trim()?.takeIf { it.startsWith("http://") || it.startsWith("https://") }

    /* ---------- channel lists ---------- */

    @Synchronized
    private fun lists(context: Context, kind: String, refresh: Boolean): Lists {
        if (kind !in KINDS) throw TvError(Lang.t("طلب غير معروف", "Unknown request"))
        val s = load(context) ?: throw TvError(Lang.t("أضف مصدر قنواتك أولاً.", "Add your channel source first."))
        val key = s.toString()
        var l = lists[kind]
        if (refresh || l == null || l.key != key || System.currentTimeMillis() - l.at >= LIST_AGE) {
            if (s.getString("type") == "xtream") lists[kind] = fetchXtream(s, kind) else lists.putAll(fetchM3u(s))
            l = lists.getValue(kind)
        }
        if (l.channels.isEmpty()) throw TvError(NONE.getValue(kind))
        return l
    }

    private fun api(s: JSONObject, action: String?) =
        "${s.getString("server")}/player_api.php?username=${Uri.encode(s.getString("username"))}&password=${Uri.encode(s.getString("password"))}" +
            if (action != null) "&action=$action" else ""

    private fun fetchXtream(s: JSONObject, kind: String): Lists {
        val word = when (kind) { "movie" -> "vod"; "series" -> "series"; else -> "live" }
        val cats = ArrayList<Pair<String, String>>()
        get(api(s, "get_${word}_categories")) { rows(it) { r -> r["category_id"]?.let { id -> cats.add(id to (r["category_name"] ?: id)) } } }
        val channels = ArrayList<Channel>()
        get(api(s, if (kind == "series") "get_series" else "get_${word}_streams")) {
            rows(it) { r ->
                val id = r[if (kind == "series") "series_id" else "stream_id"]; val name = r["name"]?.trim()
                if (id.isNullOrEmpty() || name.isNullOrEmpty()) return@rows
                val full = when (kind) {
                    "movie" -> "vo-$id." + (r["container_extension"]?.ifEmpty { null } ?: "mp4")
                    "series" -> "se-$id"
                    else -> "xt-$id"
                }
                channels.add(Channel(full, name, r["stream_icon"] ?: r["cover"] ?: "", r["category_id"] ?: "", if (kind == "movie") web(r["direct_source"]) ?: "" else ""))
            }
        }
        return Lists(s.toString(), System.currentTimeMillis(), cats, channels)
    }

    /** Reads a JSON array of flat objects one at a time: provider lists can hold tens of thousands of channels. */
    private fun rows(body: InputStream, row: (Map<String, String>) -> Unit) {
        try {
            val json = JsonReader(body.reader()).apply { isLenient = true }
            if (json.peek() != JsonToken.BEGIN_ARRAY) return
            json.beginArray()
            while (json.hasNext()) {
                if (json.peek() != JsonToken.BEGIN_OBJECT) { json.skipValue(); continue }
                val map = HashMap<String, String>()
                json.beginObject()
                while (json.hasNext()) {
                    val name = json.nextName()
                    when (json.peek()) {
                        JsonToken.STRING, JsonToken.NUMBER -> map[name] = json.nextString() // ids come as either
                        else -> json.skipValue()
                    }
                }
                json.endObject()
                row(map)
            }
        } catch (e: IllegalStateException) { throw TvError(Lang.t("المزود أرسل قائمة غير مفهومة.", "The provider sent a list that could not be read.")) }
        catch (e: android.util.MalformedJsonException) { throw TvError(Lang.t("المزود أرسل قائمة غير مفهومة.", "The provider sent a list that could not be read.")) }
    }

    /** One M3U file holds everything; movies and episodes are told apart by their links. */
    private fun fetchM3u(s: JSONObject): Map<String, Lists> = get(s.getString("url")) { body ->
        val cats = KINDS.associateWith { LinkedHashSet<String>() }; val channels = KINDS.associateWith { ArrayList<Channel>() }; val seen = HashSet<String>()
        var info: String? = null
        for (raw in body.bufferedReader().lineSequence()) {
            val line = raw.trim().removePrefix("\uFEFF")
            if (line.startsWith("#EXTINF")) info = line
            else if (line.isNotEmpty() && !line.startsWith("#")) {
                val i = info ?: continue
                info = null
                if (!Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(line)) continue
                fun attr(n: String) = Regex("$n=\"([^\"]*)\"").find(i)?.groupValues?.get(1)?.trim() ?: ""
                // The title follows the first comma outside quotes; titles may hold commas themselves.
                var quoted = false
                val comma = i.indices.firstOrNull { k -> if (i[k] == '"') quoted = !quoted; i[k] == ',' && !quoted } ?: -1
                val name = (if (comma >= 0) i.substring(comma + 1).trim() else "").ifEmpty { attr("tvg-name") }
                val id = "m3-" + MessageDigest.getInstance("SHA-1").digest(line.toByteArray()).take(8).joinToString("") { "%02x".format(it) }
                if (name.isEmpty() || !seen.add(id)) continue
                val group = attr("group-title").ifEmpty { Lang.t("قنوات", "Channels") }
                val kind = when {
                    line.contains("/series/") -> "series"
                    line.contains("/movie/") || Regex("\\.(mp4|mkv|avi|mov|m4v)(\\?|$)", RegexOption.IGNORE_CASE).containsMatchIn(line) -> "movie"
                    else -> "live"
                }
                cats.getValue(kind).add(group)
                channels.getValue(kind).add(Channel(id, name, attr("tvg-logo"), group, line))
            }
        }
        KINDS.associateWith { k -> Lists(s.toString(), System.currentTimeMillis(), cats.getValue(k).map { it to it }, channels.getValue(k)) }
    }

    /* ---------- network ---------- */

    fun open(address: String, timeout: Int): HttpURLConnection {
        var url = URL(address)
        repeat(6) {
            val c = url.openConnection() as HttpURLConnection
            c.connectTimeout = timeout; c.readTimeout = timeout * 2
            c.instanceFollowRedirects = false // followed here, because Java stops when http turns into https
            c.setRequestProperty("User-Agent", USER_AGENT)
            val code = c.responseCode
            if (code !in listOf(301, 302, 303, 307, 308)) return c
            val next = c.getHeaderField("Location")
            c.disconnect()
            if (next == null) throw IOException("redirect")
            url = URL(url, next)
            if (url.protocol !in listOf("http", "https")) throw IOException("redirect")
        }
        throw IOException("redirects")
    }

    /** Fetches a page. Never lets an address into the message, since addresses carry the login. */
    private fun <T> get(address: String, read: (InputStream) -> T): T {
        try {
            val c = open(address, 15_000)
            try {
                when (val code = c.responseCode) {
                    in 200..299 -> return c.inputStream.use(read)
                    401, 403 -> throw TvError(Lang.t("الخادم رفض الاتصال (خطأ $code). راجع بيانات الدخول أو اسأل المزود.", "The server refused the connection (error $code). Check your login or ask the provider."))
                    404 -> throw TvError(Lang.t("الخادم لم يقبل هذا العنوان أو بيانات الدخول (خطأ 404).", "The server did not accept this address or login (error 404)."))
                    else -> throw TvError(Lang.t("الخادم أعاد خطأ $code. حاول بعد قليل.", "The server returned error $code. Try again later."))
                }
            } finally { c.disconnect() }
        } catch (e: UnknownHostException) { throw TvError(Lang.t("تعذّر الوصول للعنوان. تأكد من كتابته ومن الإنترنت.", "Could not reach that address. Check the spelling and your internet connection.")) }
        catch (e: SocketTimeoutException) { throw TvError(Lang.t("الخادم تأخر في الرد. حاول مرة أخرى.", "The server took too long. Try again.")) }
        catch (e: SSLException) { throw TvError(Lang.t("هذا الخادم لا يعمل بـ https. اكتب العنوان بـ http://", "This server does not work with https. Enter the address with http://")) }
        catch (e: IOException) { throw TvError(Lang.t("تعذّر الاتصال بالخادم. تأكد من العنوان ومن الإنترنت.", "Could not connect to the server. Check the address and your internet connection.")) }
    }

    /* ---------- the saved login, encrypted with a key that never leaves the phone's key store ---------- */

    private fun prefs(context: Context) = context.getSharedPreferences("tv", Context.MODE_PRIVATE)

    private fun secret(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }

    @Synchronized
    private fun store(context: Context, s: JSONObject?) {
        lists.clear(); direct.clear()
        if (s == null) { prefs(context).edit().remove("source").apply(); return }
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, secret()) }
        val out = c.iv + c.doFinal(s.toString().toByteArray())
        prefs(context).edit().putString("source", c.iv.size.toString() + ":" + Base64.encodeToString(out, Base64.NO_WRAP)).apply()
    }

    @Synchronized
    private fun load(context: Context): JSONObject? {
        val raw = prefs(context).getString("source", null) ?: return null
        return runCatching {
            val n = raw.substringBefore(":").toInt(); val data = Base64.decode(raw.substringAfter(":"), 0)
            val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, data, 0, n)) }
            JSONObject(String(c.doFinal(data, n, data.size - n)))
        }.getOrNull() // the key is lost after some system restores: ask for the login again
    }
}

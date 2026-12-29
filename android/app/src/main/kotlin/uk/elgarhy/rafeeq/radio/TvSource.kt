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
    private const val FREE = "https://tv.elgarhy.uk/api/"
    private const val LIST_AGE = 3 * 3600_000L
    private const val KEY_ALIAS = "rafeeq.tv"

    private class Channel(val id: String, val name: String, val logo: String, val cat: String, val url: String) {
        val search = name.lowercase()
    }
    private class Lists(val key: String, val at: Long, val cats: List<Pair<String, String>>, val channels: List<Channel>)

    private var lists: Lists? = null

    /* ---------- called from the web screens ---------- */

    fun handle(context: Context, action: String, args: JSONObject): Any = when (action) {
        "status" -> status(load(context))
        "save" -> save(context, args)
        "remove" -> { store(context, null); JSONObject().put("has", false) }
        "categories" -> categories(context, args.optBoolean("refresh"))
        "channels" -> channels(context, args)
        "free" -> free(context, args.optBoolean("refresh"))
        else -> throw TvError("طلب غير معروف")
    }

    private fun status(s: JSONObject?): JSONObject {
        val out = JSONObject().put("has", s != null)
        if (s != null) out.put("type", s.getString("type")).put("expires", s.optLong("expires"))
            .put("host", Uri.parse(s.optString("server").ifEmpty { s.optString("url") }).host ?: "")
        return out
    }

    private fun save(context: Context, args: JSONObject): JSONObject {
        val s = JSONObject().put("type", args.optString("type"))
        if (args.optString("type") == "xtream") {
            val server = address(args.optString("server")).trimEnd('/')
            val user = args.optString("username").trim()
            val pass = args.optString("password").trim()
            if (user.isEmpty() || pass.isEmpty()) throw TvError("اكتب اسم المستخدم وكلمة المرور.")
            s.put("server", server).put("username", user).put("password", pass)
            val info = get(api(s, null)) { body ->
                try { JSONObject(body.reader().readText()).optJSONObject("user_info") } catch (e: JSONException) { null }
            } ?: throw TvError("هذا العنوان لا يرد كخادم Xtream Codes. راجع العنوان.")
            if (info.optString("auth", "1") == "0") throw TvError("المزود رفض اسم المستخدم أو كلمة المرور.")
            val state = info.optString("status")
            if (state.equals("Expired", true)) throw TvError("انتهى اشتراكك لدى المزود.")
            if (state.equals("Banned", true) || state.equals("Disabled", true)) throw TvError("المزود أوقف هذا الحساب.")
            s.put("expires", info.optString("exp_date").toLongOrNull() ?: 0L)
        } else {
            s.put("url", address(args.optString("url")))
            if (fetchM3u(s).channels.isEmpty()) throw TvError("هذا الرابط ليس قائمة قنوات M3U.")
        }
        store(context, s)
        return status(s)
    }

    private fun address(raw: String): String {
        var a = raw.trim()
        if (a.isEmpty()) throw TvError("اكتب عنوان الخادم.")
        if (!a.contains("://")) a = "http://$a"
        val u = Uri.parse(a)
        if (u.scheme?.lowercase() !in listOf("http", "https") || u.host.isNullOrEmpty()) throw TvError("العنوان غير صحيح. يجب أن يبدأ بـ http:// أو https://")
        return a
    }

    private fun categories(context: Context, refresh: Boolean): JSONObject {
        val l = lists(context, refresh)
        val counts = l.channels.groupingBy { it.cat }.eachCount()
        val out = JSONArray()
        for ((id, name) in l.cats) counts[id]?.let { out.put(JSONObject().put("id", id).put("name", name).put("count", it)) }
        val named = l.cats.mapTo(HashSet()) { it.first }
        val rest = counts.filterKeys { it !in named }
        if (rest.isNotEmpty()) out.put(JSONObject().put("id", "").put("name", "قنوات أخرى").put("count", rest.values.sum()))
        return JSONObject().put("items", out).put("total", l.channels.size)
    }

    /** One page of a category, or of a search through everything. */
    private fun channels(context: Context, args: JSONObject): JSONObject {
        val l = lists(context, false)
        val words = args.optString("q").lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
        val cat = args.optString("cat")
        val named = l.cats.mapTo(HashSet()) { it.first }
        val hits = when {
            words.isNotEmpty() -> l.channels.filter { c -> words.all { c.search.contains(it) } }
            cat.isEmpty() -> l.channels.filter { it.cat !in named }
            else -> l.channels.filter { it.cat == cat }
        }
        val offset = args.optInt("offset"); val limit = args.optInt("limit", 60)
        val out = JSONArray()
        hits.drop(offset).take(limit).forEach { out.put(JSONObject().put("id", it.id).put("name", it.name).put("logo", it.logo)) }
        return JSONObject().put("items", out).put("total", hits.size)
    }

    /** The free channels, checked by the Rafeeq TV server. The last good copy is kept for when it is down. */
    private fun free(context: Context, refresh: Boolean): JSONObject {
        val file = File(context.filesDir, "tv-free.json")
        if (!refresh && file.exists() && System.currentTimeMillis() - file.lastModified() < LIST_AGE)
            runCatching { return JSONObject(file.readText()) }
        try {
            val main = get(FREE + "free/channels") { JSONArray(it.reader().readText()) }
            val more = get(FREE + "iptv-org?lang=ara") { JSONObject(it.reader().readText()).getJSONArray("channels") }
            val out = JSONObject().put("main", main).put("more", more)
            val part = File(context.filesDir, "tv-free.part")
            part.writeText(out.toString()); part.renameTo(file)
            return out
        } catch (e: Exception) {
            if (e !is TvError && e !is JSONException && e !is IOException) throw e
            runCatching { return JSONObject(file.readText()) }
            throw if (e is TvError) e else TvError("تعذّر تحميل القنوات المجانية الآن.")
        }
    }

    /** Links for one of the user's own channels, in the order to try them. */
    fun links(context: Context, id: String): List<String> {
        val s = load(context) ?: throw TvError("أضف مصدر قنواتك أولاً.")
        if (id.startsWith("xt-") && s.getString("type") == "xtream") {
            val base = "${s.getString("server")}/live/${Uri.encode(s.getString("username"))}/${Uri.encode(s.getString("password"))}/${Uri.encode(id.drop(3))}"
            return listOf("$base.ts", "$base.m3u8")
        }
        return lists(context, false).channels.filter { it.id == id }.map { it.url }.ifEmpty { throw TvError("هذه القناة لم تعد في مصدر قنواتك.") }
    }

    /* ---------- channel lists ---------- */

    @Synchronized
    private fun lists(context: Context, refresh: Boolean): Lists {
        val s = load(context) ?: throw TvError("أضف مصدر قنواتك أولاً.")
        val key = s.toString()
        lists?.let { if (!refresh && it.key == key && System.currentTimeMillis() - it.at < LIST_AGE) return it }
        val fresh = if (s.getString("type") == "xtream") fetchXtream(s) else fetchM3u(s)
        if (fresh.channels.isEmpty()) throw TvError("المزود لم يرسل أي قنوات.")
        lists = fresh
        return fresh
    }

    private fun api(s: JSONObject, action: String?) =
        "${s.getString("server")}/player_api.php?username=${Uri.encode(s.getString("username"))}&password=${Uri.encode(s.getString("password"))}" +
            if (action != null) "&action=$action" else ""

    private fun fetchXtream(s: JSONObject): Lists {
        val cats = ArrayList<Pair<String, String>>()
        get(api(s, "get_live_categories")) { rows(it) { r -> r["category_id"]?.let { id -> cats.add(id to (r["category_name"] ?: id)) } } }
        val channels = ArrayList<Channel>()
        get(api(s, "get_live_streams")) {
            rows(it) { r ->
                val id = r["stream_id"]; val name = r["name"]?.trim()
                if (!id.isNullOrEmpty() && !name.isNullOrEmpty()) channels.add(Channel("xt-$id", name, r["stream_icon"] ?: "", r["category_id"] ?: "", ""))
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
        } catch (e: IllegalStateException) { throw TvError("المزود أرسل قائمة غير مفهومة.") }
        catch (e: android.util.MalformedJsonException) { throw TvError("المزود أرسل قائمة غير مفهومة.") }
    }

    private fun fetchM3u(s: JSONObject): Lists = get(s.getString("url")) { body ->
        val cats = LinkedHashSet<String>(); val channels = ArrayList<Channel>(); val seen = HashSet<String>()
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
                val group = attr("group-title").ifEmpty { "قنوات" }
                cats.add(group)
                channels.add(Channel(id, name, attr("tvg-logo"), group, line))
            }
        }
        Lists(s.toString(), System.currentTimeMillis(), cats.map { it to it }, channels)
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
                    401, 403 -> throw TvError("الخادم رفض الاتصال (خطأ $code). راجع بيانات الدخول أو اسأل المزود.")
                    404 -> throw TvError("الخادم لم يقبل هذا العنوان أو بيانات الدخول (خطأ 404).")
                    else -> throw TvError("الخادم أعاد خطأ $code. حاول بعد قليل.")
                }
            } finally { c.disconnect() }
        } catch (e: UnknownHostException) { throw TvError("تعذّر الوصول للعنوان. تأكد من كتابته ومن الإنترنت.") }
        catch (e: SocketTimeoutException) { throw TvError("الخادم تأخر في الرد. حاول مرة أخرى.") }
        catch (e: SSLException) { throw TvError("هذا الخادم لا يعمل بـ https. اكتب العنوان بـ http://") }
        catch (e: IOException) { throw TvError("تعذّر الاتصال بالخادم. تأكد من العنوان ومن الإنترنت.") }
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
        lists = null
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

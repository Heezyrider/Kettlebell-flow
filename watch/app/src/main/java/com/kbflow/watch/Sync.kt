package com.kbflow.watch

import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.SecureRandom
import java.util.Locale

/**
 * Firebase project used for syncing with the phone app. Leave both empty to
 * switch sync off. Not secret: access is controlled by firestore.rules.
 */
object FirebaseConfig {
    const val API_KEY = "AIzaSyDsC19DfMib5695NXp6nlaokQL_1hPYWMo"
    const val PROJECT_ID = "kb-flow-logz"
    val enabled: Boolean get() = API_KEY.isNotEmpty() && PROJECT_ID.isNotEmpty()
}

class SyncResult(val log: List<LogEntry>, val config: Config?)

/**
 * The watch's half of the log sync; mirrors src/sync.ts in the phone app.
 * Talks to Firestore over plain HTTPS (no Firebase SDK or Play Services):
 * anonymous sign-in, then documents under spaces/{space}/...
 * All methods block; call them off the main thread.
 */
class SyncClient(private val prefs: SharedPreferences) {
    private val signUpUrl = "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FirebaseConfig.API_KEY}"
    private val refreshUrl = "https://securetoken.googleapis.com/v1/token?key=${FirebaseConfig.API_KEY}"
    private val root = "projects/${FirebaseConfig.PROJECT_ID}/databases/(default)/documents"
    private val docsUrl = "https://firestore.googleapis.com/v1/$root"

    val linked: Boolean get() = !prefs.getString("space", null).isNullOrEmpty()
    val lastSync: Long get() = prefs.getLong("lastSync", 0)

    private fun ids(key: String): MutableSet<String> {
        val arr = JSONArray(prefs.getString(key, "[]"))
        return (0 until arr.length()).map { arr.getString(it) }.toMutableSet()
    }

    private fun saveIds(key: String, ids: Set<String>) {
        prefs.edit().putString(key, JSONArray(ids.toList()).toString()).apply()
    }

    /* ---------- http ---------- */

    private class Reply(val status: Int, val body: String) {
        val ok: Boolean get() = status in 200..299
        fun json(): JSONObject = JSONObject(body.ifEmpty { "{}" })
    }

    private fun http(method: String, url: String, body: String? = null, contentType: String = "application/json", token: String? = null): Reply {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = method
            conn.connectTimeout = 15_000
            conn.readTimeout = 20_000
            token?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", contentType)
                conn.outputStream.use { it.write(body.toByteArray()) }
            }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            return Reply(status, stream?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            conn.disconnect()
        }
    }

    /* ---------- auth ---------- */

    private fun token(): String {
        val now = System.currentTimeMillis()
        prefs.getString("idToken", null)?.let { if (prefs.getLong("tokenExp", 0) > now + 60_000) return it }
        prefs.getString("refreshToken", null)?.let { refresh ->
            val r = http("POST", refreshUrl, "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refresh, "UTF-8"), "application/x-www-form-urlencoded")
            if (r.ok) {
                val j = r.json()
                return storeToken(j.getString("id_token"), j.getString("refresh_token"), j.getString("expires_in"), now)
            }
        }
        val r = http("POST", signUpUrl, """{"returnSecureToken":true}""")
        if (!r.ok) error("Sign-in failed (${r.status})")
        val j = r.json()
        return storeToken(j.getString("idToken"), j.getString("refreshToken"), j.getString("expiresIn"), now)
    }

    private fun storeToken(id: String, refresh: String, expiresIn: String, now: Long): String {
        prefs.edit().putString("idToken", id).putString("refreshToken", refresh).putLong("tokenExp", now + expiresIn.toLong() * 1000).apply()
        return id
    }

    /* ---------- documents ---------- */

    private fun fields(doc: JSONObject): JSONObject = doc.optJSONObject("fields") ?: JSONObject()

    private fun str(f: JSONObject, key: String): String? = f.optJSONObject(key)?.let { if (it.has("stringValue")) it.getString("stringValue") else null }

    private fun num(f: JSONObject, key: String): Long? = f.optJSONObject(key)?.let {
        when {
            it.has("integerValue") -> it.getString("integerValue").toLongOrNull()
            it.has("doubleValue") -> it.getDouble("doubleValue").toLong()
            else -> null
        }
    }

    private fun bool(f: JSONObject, key: String): Boolean = f.optJSONObject(key)?.optBoolean("booleanValue", false) ?: false

    private fun sv(v: String) = JSONObject().put("stringValue", v)
    private fun iv(v: Long) = JSONObject().put("integerValue", v.toString())
    private fun bv(v: Boolean) = JSONObject().put("booleanValue", v)

    private fun getDoc(path: String): JSONObject? {
        val r = http("GET", "$docsUrl/$path", token = token())
        if (r.status == 404) return null
        if (!r.ok) error("Read failed (${r.status})")
        return fields(r.json())
    }

    /** Creates or replaces a document. Uses :commit because plain HttpURLConnection has no PATCH. */
    private fun setDoc(path: String, fields: JSONObject) {
        val write = JSONObject().put("update", JSONObject().put("name", "$root/$path").put("fields", fields))
        val r = http("POST", "$docsUrl:commit", JSONObject().put("writes", JSONArray().put(write)).toString(), token = token())
        if (!r.ok) error("Write failed (${r.status})")
    }

    private fun deleteDoc(path: String) {
        val body = JSONObject().put("writes", JSONArray().put(JSONObject().put("delete", "$root/$path"))).toString()
        http("POST", "$docsUrl:commit", body, token = token())
    }

    private fun listDocs(path: String): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        var pageToken = ""
        do {
            val page = if (pageToken.isEmpty()) "" else "&pageToken=" + URLEncoder.encode(pageToken, "UTF-8")
            val r = http("GET", "$docsUrl/$path?pageSize=300$page", token = token())
            if (!r.ok) error("List failed (${r.status})")
            val j = r.json()
            val docs = j.optJSONArray("documents")
            if (docs != null) for (i in 0 until docs.length()) out += fields(docs.getJSONObject(i))
            pageToken = j.optString("nextPageToken", "")
        } while (pageToken.isNotEmpty())
        return out
    }

    /* ---------- motion recordings ---------- */

    /**
     * Uploads one motion recording to rec/{key}/items/{id}. Works without a
     * phone link: the recording code alone names where it goes.
     */
    fun saveRecording(key: String, rec: JSONObject) {
        val f = JSONObject()
        for (name in listOf("id", "exercise", "wrist", "device", "app", "data")) f.put(name, sv(rec.optString(name)))
        for (name in listOf("reps", "at", "durationMs", "samples")) f.put(name, iv(rec.optLong(name)))
        setDoc("rec/$key/items/${rec.getString("id")}", f)
    }

    /* ---------- linking ---------- */

    /**
     * A 6-digit code, valid ten minutes, that a phone can enter under "Join with a code" to join
     * this watch's space. This is how a new phone gets the whole log back when the old one is gone.
     * Null when the watch is not linked.
     */
    fun createCode(): String? {
        val space = prefs.getString("space", null) ?: return null
        val random = SecureRandom()
        repeat(8) {
            val code = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000))
            val existing = getDoc("pair/$code")
            if (existing != null && (num(existing, "expires") ?: 0) > System.currentTimeMillis()) return@repeat
            setDoc("pair/$code", JSONObject().put("space", sv(space)).put("expires", iv(System.currentTimeMillis() + 10 * 60 * 1000)))
            return code
        }
        return null
    }

    /** Joins the phone's space using the 6-digit code it shows. False for a wrong or expired code. */
    fun join(code: String): Boolean {
        if (code.length != 6 || !code.all { it.isDigit() }) return false
        val doc = getDoc("pair/$code") ?: return false
        val space = str(doc, "space") ?: return false
        if ((num(doc, "expires") ?: 0) < System.currentTimeMillis()) return false
        prefs.edit().putString("space", space).remove("uploaded").remove("deletions").remove("configAppliedAt").apply()
        runCatching { deleteDoc("pair/$code") }
        return true
    }

    fun unlink() {
        prefs.edit().remove("space").remove("uploaded").remove("deletions").remove("configAppliedAt").remove("lastSync").apply()
    }

    fun noteDeleted(id: String) {
        if (!linked) return
        saveIds("deletions", ids("deletions") + id)
        saveIds("uploaded", ids("uploaded") - id)
    }

    fun noteEdited(id: String) {
        if (!linked) return
        saveIds("uploaded", ids("uploaded") - id)
    }

    /* ---------- sync ---------- */

    /**
     * Two-way merge of the log (later edit wins), plus the phone's current
     * sequence when it is newer than the one applied here.
     */
    fun sync(local: List<LogEntry>): SyncResult {
        val space = prefs.getString("space", null) ?: return SyncResult(local, null)
        val base = "spaces/$space"

        val deletions = ids("deletions")
        // Deleted here: never uploaded again and never taken back from the cloud copy in this sync.
        val deleted = deletions.toSet()
        for (id in deletions.toList()) {
            setDoc("$base/log/$id", JSONObject().put("id", sv(id)).put("deleted", bv(true)).put("at", iv(System.currentTimeMillis())))
            deletions -= id
            saveIds("deletions", deletions)
        }

        val uploaded = ids("uploaded")
        for (e in local) {
            if (e.id in uploaded || e.id in deleted) continue
            val f = JSONObject()
                .put("id", sv(e.id)).put("at", iv(e.at))
                .put("sequenceId", sv(e.sequenceId)).put("sequenceName", sv(e.sequenceName))
                .put("rounds", iv(e.rounds.toLong())).put("plannedRounds", iv(e.plannedRounds.toLong()))
                .put("reps", iv(e.reps.toLong())).put("minutes", iv(e.minutes.toLong()))
                .put("source", sv(e.source)).put("deleted", bv(false))
            e.difficulty?.let { f.put("difficulty", iv(it.toLong())) }
            e.updatedAt?.let { f.put("updatedAt", iv(it)) }
            setDoc("$base/log/${e.id}", f)
            uploaded += e.id
            saveIds("uploaded", uploaded)
        }

        val byId = LinkedHashMap(local.associateBy { it.id })
        for (f in listDocs("$base/log")) {
            val id = str(f, "id") ?: continue
            if (bool(f, "deleted") || id in deleted) {
                byId.remove(id)
                uploaded -= id
                continue
            }
            uploaded += id
            val mine = byId[id]
            val remoteEdit = num(f, "updatedAt") ?: 0
            if (mine != null && (mine.updatedAt ?: 0) >= remoteEdit) continue
            byId[id] = LogEntry(
                id = id,
                at = num(f, "at") ?: continue,
                rounds = (num(f, "rounds") ?: 0).toInt(),
                plannedRounds = (num(f, "plannedRounds") ?: 0).toInt(),
                reps = (num(f, "reps") ?: 0).toInt(),
                minutes = (num(f, "minutes") ?: 0).toInt(),
                difficulty = num(f, "difficulty")?.toInt(),
                sequenceId = str(f, "sequenceId") ?: "default",
                sequenceName = str(f, "sequenceName") ?: "",
                source = str(f, "source") ?: "phone",
                updatedAt = num(f, "updatedAt"),
            )
        }
        saveIds("uploaded", uploaded)

        var config: Config? = null
        getDoc("$base/meta/config")?.let { f ->
            val updatedAt = num(f, "updatedAt") ?: 0
            val json = str(f, "json")
            if (json != null && updatedAt > prefs.getLong("configAppliedAt", 0)) {
                config = parseConfig(json)
                if (config != null) prefs.edit().putLong("configAppliedAt", updatedAt).apply()
            }
        }

        prefs.edit().putLong("lastSync", System.currentTimeMillis()).apply()
        return SyncResult(byId.values.sortedBy { it.at }, config)
    }

    /** The phone publishes { sequenceId, sequenceName, rounds, restSec, delaySec, weekGoal, language, steps: [{ exercise, reps, enabled }] }. */
    private fun parseConfig(json: String): Config? = runCatching {
        val o = JSONObject(json)
        val arr = o.getJSONArray("steps")
        val steps = (0 until arr.length()).mapNotNull { i ->
            val s = arr.getJSONObject(i)
            Exercise.byId(s.getString("exercise"))?.let { Step(it, s.getInt("reps"), s.optBoolean("enabled", true)) }
        }
        if (steps.isEmpty()) return null
        // The sensor switch is a watch-only setting; the caller keeps its own value.
        Config(
            steps = steps,
            rounds = o.getInt("rounds").coerceIn(1, 30),
            restSec = o.getInt("restSec").coerceIn(30, 300),
            delaySec = o.getInt("delaySec").coerceIn(3, 10),
            sequenceId = o.optString("sequenceId", "default"),
            sequenceName = o.optString("sequenceName", "Kettlebell Flow"),
            weekGoal = o.optInt("weekGoal", DEFAULT_WEEK_GOAL).coerceIn(1, 7),
            language = language(o),
        )
    }.getOrNull()
}

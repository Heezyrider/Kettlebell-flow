package com.kbflow.watch

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/** Same exercise ids as the phone app, so logs and sequences can be shared later. */
enum class Exercise(val id: String, val title: String, val defaultReps: Int) {
    ROWS("rows", "Rows", 5),
    CLEANS("cleans", "Cleans", 5),
    SWINGS("swings", "Swings", 5),
    SQUATS("squats", "Goblet squats", 5),
    CURLS("curls", "Bicep curls", 5),
    TRICEPS("triceps", "Tricep extensions", 5),
    PULLOVERS("pullovers", "Pullovers", 5),
    HALOS("halos", "Halos", 10),
    PUSHUPS("pushups", "Push-ups", 10);

    companion object {
        fun byId(id: String): Exercise? = entries.firstOrNull { it.id == id }
    }
}

data class Step(val exercise: Exercise, val reps: Int, val enabled: Boolean = true)

data class Config(
    val steps: List<Step> = Exercise.entries.map { Step(it, it.defaultReps) },
    val rounds: Int = 5,
    val restSec: Int = 150,
    val delaySec: Int = 5,
    /** Which of the phone's sequences this is, once synced. */
    val sequenceId: String = "default",
    val sequenceName: String = "Kettlebell Flow",
    /** Count reps from the motion sensors where the exercise supports it. */
    val sensor: Boolean = true,
    /** Training days a week the user aims for; set on the phone and synced. */
    val weekGoal: Int = DEFAULT_WEEK_GOAL,
    /** The phone's language, "en" or "et", synced; null until then (the watch's own language). */
    val language: String? = null,
)

/** One finished workout. Field names match the phone app's log. */
data class LogEntry(
    val id: String,
    val at: Long,
    val rounds: Int,
    val plannedRounds: Int,
    val reps: Int,
    val minutes: Int,
    /** 1 = very easy ... 6 = max effort; null when the rating was skipped. */
    val difficulty: Int?,
    val sequenceId: String = "default",
    val sequenceName: String = "Kettlebell Flow",
    /** Which device logged it. */
    val source: String = "watch",
    /** Set when edited; the later edit wins when devices sync. */
    val updatedAt: Long? = null,
)

val DIFFICULTY_LABELS = listOf("Very easy", "Easy", "Moderate", "Hard", "Very hard", "Max effort")

const val EASY_MAX = 2
const val EASY_RUN = 3

private fun dayOf(ms: Long, zone: ZoneId): Long = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate().toEpochDay()

fun doneToday(log: List<LogEntry>, now: Long, zone: ZoneId = ZoneId.systemDefault()): Boolean =
    log.any { dayOf(it.at, zone) == dayOf(now, zone) }

/** Training days a week the user aims for; a week "counts" when it reaches this. Same default as the phone. */
const val DEFAULT_WEEK_GOAL = 4

/** Epoch day of the Monday of the week containing [day]. */
private fun weekStart(day: Long): Long = LocalDate.ofEpochDay(day).with(DayOfWeek.MONDAY).toEpochDay()

/** Training days so far in the week containing [now]. */
fun daysThisWeek(log: List<LogEntry>, now: Long, zone: ZoneId = ZoneId.systemDefault()): Int {
    val week = weekStart(dayOf(now, zone))
    // A day counts once a round was finished: a workout with no finished round is not a training day (same as the phone).
    return log.filter { it.rounds > 0 }.map { dayOf(it.at, zone) }.toSet().count { weekStart(it) == week }
}

/**
 * Weeks in a row that reached [goal] training days, ending with the current week.
 * The current week counts once it reaches the goal; until then it does not break
 * the run, because it is not over yet. Rest days never break it. Mirrors weekStreak in src/stats.ts.
 */
fun weekStreak(log: List<LogEntry>, now: Long, goal: Int = DEFAULT_WEEK_GOAL, zone: ZoneId = ZoneId.systemDefault()): Int {
    val perWeek = log.filter { it.rounds > 0 }.map { dayOf(it.at, zone) }.toSet().groupingBy { weekStart(it) }.eachCount()
    fun met(monday: Long) = (perWeek[monday] ?: 0) >= goal
    var monday = weekStart(dayOf(now, zone))
    var n = if (met(monday)) 1 else 0
    monday -= 7
    while (met(monday)) {
        n++
        monday -= 7
    }
    return n
}

/** True when the last EASY_RUN workouts of this sequence were all completed at the current round count and rated easy. */
fun shouldSuggestRound(log: List<LogEntry>, currentRounds: Int, sequenceId: String = "default"): Boolean {
    val recent = log.filter { it.sequenceId == sequenceId }.takeLast(EASY_RUN)
    return recent.size == EASY_RUN && recent.all {
        it.difficulty != null && it.difficulty <= EASY_MAX && it.plannedRounds == currentRounds && it.rounds >= it.plannedRounds
    }
}

/** "en" or "et" from a config JSON; anything else is no choice. */
fun language(o: JSONObject): String? = o.optString("language").takeIf { it == "en" || it == "et" }

fun formatTime(totalSec: Int): String = "%d:%02d".format(totalSec / 60, totalSec % 60)

/** Settings and the workout log, kept on the watch. */
class Store(private val context: Context) {
    private val prefs = context.getSharedPreferences("kbflow", Context.MODE_PRIVATE)

    fun loadConfig(): Config = runCatching {
        val o = JSONObject(prefs.getString("config", null) ?: return Config())
        val arr = o.getJSONArray("steps")
        val steps = (0 until arr.length()).mapNotNull { i ->
            val s = arr.getJSONObject(i)
            Exercise.byId(s.getString("exercise"))?.let { Step(it, s.getInt("reps"), s.optBoolean("enabled", true)) }
        }
        Config(
            steps.ifEmpty { Config().steps }, o.getInt("rounds"), o.getInt("restSec"), o.getInt("delaySec"),
            o.optString("sequenceId", "default"), o.optString("sequenceName", "Kettlebell Flow"),
            o.optBoolean("sensor", true),
            o.optInt("weekGoal", DEFAULT_WEEK_GOAL).coerceIn(1, 7),
            language(o),
        )
    }.getOrDefault(Config())

    fun saveConfig(c: Config) {
        val steps = JSONArray()
        c.steps.forEach { steps.put(JSONObject().put("exercise", it.exercise.id).put("reps", it.reps).put("enabled", it.enabled)) }
        val o = JSONObject().put("steps", steps).put("rounds", c.rounds).put("restSec", c.restSec).put("delaySec", c.delaySec)
            .put("sequenceId", c.sequenceId).put("sequenceName", c.sequenceName).put("sensor", c.sensor).put("weekGoal", c.weekGoal)
        c.language?.let { o.put("language", it) }
        prefs.edit().putString("config", o.toString()).apply()
    }

    fun loadLog(): List<LogEntry> = runCatching {
        val arr = JSONArray(prefs.getString("log", "[]"))
        (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            LogEntry(
                o.getString("id"), o.getLong("at"), o.getInt("rounds"), o.getInt("plannedRounds"),
                o.getInt("reps"), o.getInt("minutes"), if (o.has("difficulty")) o.getInt("difficulty") else null,
                o.optString("sequenceId", "default"), o.optString("sequenceName", "Kettlebell Flow"),
                o.optString("source", "watch"), if (o.has("updatedAt")) o.getLong("updatedAt") else null,
            )
        }
    }.getOrDefault(emptyList())

    fun saveLog(log: List<LogEntry>) {
        val arr = JSONArray()
        for (e in log) {
            val o = JSONObject().put("id", e.id).put("at", e.at).put("rounds", e.rounds).put("plannedRounds", e.plannedRounds)
                .put("reps", e.reps).put("minutes", e.minutes)
                .put("sequenceId", e.sequenceId).put("sequenceName", e.sequenceName).put("source", e.source)
            e.difficulty?.let { o.put("difficulty", it) }
            e.updatedAt?.let { o.put("updatedAt", it) }
            arr.put(o)
        }
        prefs.edit().putString("log", arr.toString()).apply()
    }

    /** Separate file for sync bookkeeping (link, tokens, what has been uploaded). */
    val syncPrefs: android.content.SharedPreferences = context.getSharedPreferences("kbflow.sync", Context.MODE_PRIVATE)
}

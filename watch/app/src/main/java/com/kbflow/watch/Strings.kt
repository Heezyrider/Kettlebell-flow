package com.kbflow.watch

import java.util.Locale

/**
 * The watch's language: English (the source text) or Estonian, the same words as the phone (src/i18n-et.ts).
 *
 * It follows the phone: the phone publishes its language with the workout config. Until the first sync it
 * follows the watch's own system language. Plain English text is the key; phrases whose words change with a
 * number are functions. Estonian takes the partitive singular after any number but 1 ("5 kordust",
 * "3 seeriat") and writes "x of y" with the elative ("3 seeriat 5-st"). The motion recorder (RecScreen) is a
 * developer tool and stays in English.
 */
object I18n {
    @Volatile
    var et: Boolean = false
        private set

    /** "en", "et", or null (no synced choice yet: the watch's own language). */
    fun use(language: String?) {
        et = (language ?: Locale.getDefault().language) == "et"
    }

    val locale: Locale get() = if (et) Locale("et", "EE") else Locale.getDefault()
}

private val ET = mapOf(
    // Home
    "done today" to "täna tehtud",
    "Start" to "Start",
    "voice ready" to "hääl valmis",
    "rounds" to "seeriad",
    "rest" to "puhkus",
    "preview" to "loendus",
    "Sensor counting on" to "Andur: sees",
    "Sensor counting off" to "Andur: väljas",
    "exercises · tap to skip" to "harjutused · puuduta, et vahele jätta",
    "on" to "sees",
    "skip" to "vahele",
    "phone sync" to "sünkroonimine",
    "Link phone" to "Seo telefon",
    "Link a new phone" to "Seo uus telefon",
    "log · tap to edit" to "logi · puuduta, et muuta",
    "no workouts yet" to "treeninguid pole veel",
    "phone" to "telefon",
    // Sync and linking
    "syncing" to "sünkroonin",
    "sync failed" to "sünkroonimisviga",
    "not synced yet" to "sünkroonimata",
    "checking" to "kontrollin",
    "wrong or expired code" to "vale või aegunud kood",
    "code from phone" to "kood telefonist",
    "on the phone: Join with a code" to "telefonis: Liitu koodiga",
    "no connection, try again" to "ühendus puudub",
    "valid 10 minutes" to "kehtib 10 minutit",
    "Done" to "Valmis",
    // A log entry
    "Back" to "Tagasi",
    "Delete" to "Kustuta",
    "Sure?" to "Kindel?",
    // Workout
    "tap to start" to "puuduta, et alustada",
    "sensor counts · tap +1" to "andur loendab · puudutus +1",
    "tap +1 · hold menu" to "puudutus +1 · hoia: menüü",
    "Go" to "Alusta",
    "Finish" to "Lõpeta",
    "nothing counted" to "kordusi ei loendatud",
    "not logged" to "ei salvestatud",
    "Restart round" to "Alusta uuesti",
    "Leave" to "Lahku",
    "how hard?  1 easy · 6 max" to "kui raske?  1 kerge · 6 raskeim",
    "Restart" to "Uuesti",
    "+1 round" to "+1 seeria",
    "Skip" to "Vahele",
    "paused" to "pausil",
    "Resume" to "Jätka",
    "Skip exercise" to "Jäta vahele",
    "End workout" to "Lõpeta treening",
    // Exercises, as on the phone
    "Rows" to "Sõudmine",
    "Cleans" to "Rinnale tõste",
    "Swings" to "Kiik",
    "Goblet squats" to "Kükk",
    "Bicep curls" to "Biitsepsi kõverdused",
    "Tricep extensions" to "Tritsepsi sirutused",
    "Pullovers" to "Ülepea tõsted",
    "Halos" to "Halo vaheldumisi",
    "Push-ups" to "Kätekõverdused",
)

/** Translates plain English text into the watch's language. */
fun tr(en: String, et: Boolean = I18n.et): String = if (et) ET[en] ?: en else en

private fun pl(n: Int, one: String, other: String) = if (n == 1) one else other

fun Exercise.label(et: Boolean = I18n.et): String = tr(title, et)

fun repsText(n: Int, et: Boolean = I18n.et): String = if (et) "$n ${pl(n, "kordus", "kordust")}" else "$n ${pl(n, "rep", "reps")}"

/** "3/5 rounds · 120 reps" / "3 seeriat 5-st · 120 kordust". */
fun roundsRepsText(done: Int, planned: Int, reps: Int): String =
    if (I18n.et) "$done ${pl(done, "seeria", "seeriat")} $planned-st · ${repsText(reps)}" else "$done/$planned rounds · $reps reps"

/** Beside the streak number: weeks in a row at the weekly goal. */
fun streakText(streak: Int, goal: Int): String =
    if (I18n.et) pl(streak, "nädal järjest", "nädalat järjest") else if (streak == 1) "week at $goal days" else "weeks at $goal days"

fun thisWeekText(days: Int, goal: Int): String = if (I18n.et) "sel nädalal $days/$goal" else "this week $days/$goal"

/** Three easy workouts in a row: offer one more round. */
fun moreRoundsText(rounds: Int): String = if (I18n.et) "Proovi $rounds seeriat" else "Easy ×$EASY_RUN — go to $rounds rounds"

fun preparingVoiceText(ready: Int, total: Int): String =
    if (I18n.et) "hääl valmib $ready/$total · oota värinat" else "preparing voice $ready/$total · wait for buzz"

fun syncedText(time: String): String = if (I18n.et) "sünkroonitud $time" else "synced $time"

fun buildText(version: String): String = if (I18n.et) "versioon $version" else "build $version"

/** Round and exercise: "R2/5 · 3/9" / "S2/5 · 3/9" (seeria). */
fun positionText(round: Int, rounds: Int, step: Int, steps: Int): String = "${if (I18n.et) "S" else "R"}$round/$rounds · $step/$steps"

fun ofRepsText(reps: Int): String = if (I18n.et) "/ $reps" else "of $reps"

fun nextRoundText(round: Int, rounds: Int): String = if (I18n.et) "järgmine: seeria $round/$rounds" else "next: round $round/$rounds"

fun roundSkippedText(round: Int): String = if (I18n.et) "seeria $round jäi vahele" else "round $round skipped"

fun roundSkippedRateText(round: Int): String = if (I18n.et) "seeria $round jäi vahele · kui raske?" else "round $round skipped · how hard?"

fun plusSecondsText(sec: Int): String = if (I18n.et) "+$sec s" else "+${sec}s"

/** Short date in the log: "Fri 4 Dec" / "R, 4. dets". */
fun shortDatePattern(): String = if (I18n.et) "EEE, d. MMM" else "EEE d MMM"

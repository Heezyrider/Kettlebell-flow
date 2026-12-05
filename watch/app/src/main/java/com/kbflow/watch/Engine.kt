package com.kbflow.watch

import kotlin.math.max

enum class Phase { INTRO, ACTIVE, TRANSITION, REST, RATING }

/** Sounds, speech and haptics the engine asks for. */
interface Cues {
    fun say(text: String)
    fun countdownTick()
    fun go()
    fun rep()
    fun stepDone()
}

/**
 * The spoken phrases. `et` is the voice's language: Estonian only when the watch has an Estonian voice
 * (Coach.speaksEstonian), so an English voice never reads Estonian; otherwise English, as on the phone.
 */
fun introPhrase(round: Int, firstOfRound: Boolean, step: Step, et: Boolean = false): String =
    if (et) (if (firstOfRound) "Seeria $round. " else "") + "${step.exercise.label(true)}, ${repsText(step.reps, true)}"
    else (if (firstOfRound) "Round $round. " else "") + "${step.exercise.title}, ${step.reps} reps"

/** One phrase, not two: a new phrase cuts off the one playing. */
fun roundDonePhrase(round: Int, et: Boolean = false): String = if (et) "Seeria $round tehtud. Puhkus." else "Round $round complete. Rest."
/** Every exercise in the round was skipped: it does not count and the workout stops there (DESIGN.md, Today). */
fun roundSkippedPhrase(round: Int, et: Boolean = false): String = if (et) "Seeria $round jäi vahele." else "Round $round skipped."
fun completePhrase(et: Boolean = false): String = if (et) "Treening tehtud. Kui raske oli?" else "Workout complete. How hard was it?"
fun endedPhrase(et: Boolean = false): String = if (et) "Treening lõpetatud. Kui raske oli?" else "Workout ended. How hard was it?"

/** Everything a workout with these settings can say, so the voice can be rendered ahead of time. */
fun workoutPhrases(steps: List<Step>, rounds: Int, et: Boolean = false): List<String> {
    val on = steps.filter { it.enabled }
    if (on.isEmpty()) return emptyList()
    return buildList {
        // One round beyond the plan covers "one more round".
        for (round in 1..rounds + 1) add(introPhrase(round, true, on[0], et))
        on.drop(1).forEach { add(introPhrase(1, false, it, et)) }
        for (round in 1..rounds) add(roundDonePhrase(round, et))
        // One round beyond the plan covers a skipped "one more round".
        for (round in 1..rounds + 1) add(roundSkippedPhrase(round, et))
        add(completePhrase(et))
        add(endedPhrase(et))
    }
}

/**
 * The workout state machine, free of Android code so it can be unit-tested:
 *
 *   INTRO -> ACTIVE -> TRANSITION -> (INTRO ...) -> REST (starts by itself) -> INTRO ...
 *                                                   \-> RATING (after the last round)
 *
 * Call [tick] regularly with the elapsed milliseconds. Reps arrive through
 * [addRep], whether from a tap or (later) from the motion sensors.
 */
class WorkoutEngine(
    steps: List<Step>,
    rounds: Int,
    private val restSec: Int,
    private val delaySec: Int,
    private val cues: Cues,
    /** Speak in Estonian (see introPhrase). */
    private val voiceEt: Boolean = false,
) {
    val steps: List<Step> = steps.filter { it.enabled }
    var rounds = rounds
        private set
    var phase = Phase.INTRO
        private set
    var round = 1
        private set
    var stepIdx = 0
        private set
    var reps = 0
        private set
    var totalReps = 0
        private set
    /** Rounds that count: a round where every exercise was skipped is not a round done. */
    var roundsDone = 0
        private set
    /** The round just ended had every exercise skipped: no rest, no next round, the rating screen offers a restart. */
    var skippedRound = false
        private set
    private var roundStartReps = 0
    var paused = false
    var timerMs = 0L
        private set
    var timerTotalMs = 1L
        private set
    private var activeMs = 0L

    val step: Step get() = steps[stepIdx]
    val nextStep: Step? get() = steps.getOrNull(stepIdx + 1)
    val minutes: Int get() = ((activeMs + 30_000) / 60_000).toInt()
    val complete: Boolean get() = roundsDone >= rounds

    fun start() = intro(0)

    private fun setTimer(ms: Long) {
        timerMs = ms
        timerTotalMs = max(ms, 1)
    }

    private fun secondsLeft(): Long = (timerMs + 999) / 1000

    private fun intro(index: Int) {
        phase = Phase.INTRO
        stepIdx = index
        reps = 0
        setTimer(delaySec * 1000L)
        cues.say(introPhrase(round, index == 0, step, voiceEt))
    }

    fun tick(dtMs: Long) {
        if (paused || phase == Phase.RATING) return
        activeMs += dtMs
        if (phase != Phase.INTRO && phase != Phase.REST && phase != Phase.TRANSITION) return
        val before = secondsLeft()
        timerMs -= dtMs
        if (timerMs <= 0) {
            when (phase) {
                Phase.INTRO -> begin()
                Phase.REST -> nextRound()
                else -> advance()
            }
        } else if (phase != Phase.TRANSITION && secondsLeft() != before && secondsLeft() <= 3) {
            cues.countdownTick()
        }
    }

    /** Ends the preview early ("start now"). */
    fun begin() {
        if (phase != Phase.INTRO) return
        phase = Phase.ACTIVE
        cues.go()
    }

    fun addRep() {
        if (phase != Phase.ACTIVE || paused) return
        reps++
        totalReps++
        if (reps >= step.reps) completeStep() else cues.rep()
    }

    /** Target reached, or "Done" pressed. A short beat follows before the next exercise. */
    fun completeStep() {
        if (phase != Phase.ACTIVE) return
        phase = Phase.TRANSITION
        setTimer(700)
        cues.stepDone()
    }

    fun skip() {
        if (phase == Phase.ACTIVE || phase == Phase.INTRO || phase == Phase.TRANSITION) advance()
    }

    private fun advance() {
        if (stepIdx + 1 < steps.size) intro(stepIdx + 1) else roundDone()
    }

    private fun roundDone() {
        // Nothing done in this round: it does not count, and there is nothing to rest from (user decision).
        if (totalReps == roundStartReps) {
            skippedRound = true
            paused = false
            phase = Phase.RATING
            cues.say(roundSkippedPhrase(round, voiceEt))
            return
        }
        roundsDone++
        if (round >= rounds) {
            finish()
        } else {
            // Rest starts by itself: the watch is on a wrist mid-workout, not in a hand (DESIGN.md, Keep).
            phase = Phase.REST
            setTimer(restSec * 1000L)
            cues.say(roundDonePhrase(round, voiceEt))
        }
    }

    fun addRest(seconds: Int) {
        if (phase != Phase.REST) return
        timerMs += seconds * 1000L
        timerTotalMs = max(timerTotalMs, timerMs)
    }

    fun nextRound() {
        if (phase != Phase.REST && phase != Phase.RATING) return
        round++
        roundStartReps = totalReps
        skippedRound = false
        intro(0)
    }

    /** After a fully skipped round: the same round again, from its first exercise. */
    fun restartRound() {
        if (phase != Phase.RATING || !skippedRound) return
        skippedRound = false
        intro(0)
    }

    fun oneMoreRound() {
        rounds = max(rounds, round + 1)
        nextRound()
    }

    /** Goes to the rating screen; whatever was done so far is what gets logged. */
    fun finish() {
        paused = false
        phase = Phase.RATING
        cues.say(if (complete) completePhrase(voiceEt) else endedPhrase(voiceEt))
    }
}

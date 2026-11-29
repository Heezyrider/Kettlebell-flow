package com.kbflow.watch

import kotlin.math.max

enum class Phase { INTRO, ACTIVE, TRANSITION, ROUND_DONE, REST, RATING }

/** Sounds, speech and haptics the engine asks for. */
interface Cues {
    fun say(text: String)
    fun countdownTick()
    fun go()
    fun rep()
    fun stepDone()
}

/**
 * The workout state machine, free of Android code so it can be unit-tested:
 *
 *   INTRO -> ACTIVE -> TRANSITION -> (INTRO ...) -> ROUND_DONE -> REST -> INTRO ...
 *                                                            \-> RATING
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
    var roundsDone = 0
        private set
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
        cues.say((if (index == 0) "Round $round. " else "") + "${step.exercise.title}, ${step.reps} reps")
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
        roundsDone = round
        if (round >= rounds) {
            finish()
        } else {
            phase = Phase.ROUND_DONE
            cues.say("Round $round complete")
        }
    }

    fun rest() {
        if (phase != Phase.ROUND_DONE) return
        phase = Phase.REST
        setTimer(restSec * 1000L)
        cues.say("Rest")
    }

    fun addRest(seconds: Int) {
        if (phase != Phase.REST) return
        timerMs += seconds * 1000L
        timerTotalMs = max(timerTotalMs, timerMs)
    }

    fun nextRound() {
        if (phase != Phase.ROUND_DONE && phase != Phase.REST && phase != Phase.RATING) return
        round++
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
        cues.say(if (complete) "Workout complete. How hard was it?" else "Workout ended. How hard was it?")
    }
}

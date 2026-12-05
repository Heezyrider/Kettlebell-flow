package com.kbflow.watch

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId

private class FakeCues : Cues {
    val said = mutableListOf<String>()
    var reps = 0
    var ticks = 0
    override fun say(text: String) { said += text }
    override fun countdownTick() { ticks++ }
    override fun go() {}
    override fun rep() { reps++ }
    override fun stepDone() {}
}

class EngineTest {
    private val cues = FakeCues()
    private val steps = listOf(Step(Exercise.ROWS, 2), Step(Exercise.CLEANS, 3, enabled = false), Step(Exercise.SWINGS, 1))

    private fun engine(rounds: Int = 2) = WorkoutEngine(steps, rounds, restSec = 60, delaySec = 5, cues = cues).also { it.start() }

    /** Lets time pass in 100 ms ticks. */
    private fun WorkoutEngine.run(ms: Long) = repeat((ms / 100).toInt()) { tick(100) }

    @Test
    fun `announces and counts down the preview, then goes active`() {
        val e = engine()
        assertEquals(Phase.INTRO, e.phase)
        assertEquals("Round 1. Rows, 2 reps", cues.said.last())
        e.run(4900)
        assertEquals(Phase.INTRO, e.phase)
        assertEquals(3, cues.ticks)
        e.run(200)
        assertEquals(Phase.ACTIVE, e.phase)
    }

    @Test
    fun `reaching the target moves to the next enabled exercise`() {
        val e = engine()
        e.begin()
        e.addRep()
        assertEquals(1, cues.reps)
        e.addRep()
        assertEquals(Phase.TRANSITION, e.phase)
        e.run(800)
        assertEquals(Phase.INTRO, e.phase)
        assertEquals(Exercise.SWINGS, e.step.exercise) // cleans is switched off
        assertEquals("Swings, 1 reps", cues.said.last())
    }

    @Test
    fun `rest counts down and starts the next round by itself`() {
        val e = engine()
        e.begin(); e.addRep(); e.skip(); e.skip()
        // No tap: the end of a round goes straight into rest.
        assertEquals(Phase.REST, e.phase)
        assertEquals(1, e.roundsDone)
        assertEquals(roundDonePhrase(1), cues.said.last())
        e.addRest(30)
        e.run(89_000)
        assertEquals(Phase.REST, e.phase)
        e.run(1_200)
        assertEquals(Phase.INTRO, e.phase)
        assertEquals(2, e.round)
    }

    @Test
    fun `the last round ends on the rating screen`() {
        val e = engine(rounds = 1)
        e.begin(); e.addRep(); e.addRep(); e.run(800)
        e.begin(); e.addRep(); e.run(800)
        assertEquals(Phase.RATING, e.phase)
        assertTrue(e.complete)
        assertEquals(3, e.totalReps)
        e.oneMoreRound()
        assertEquals(2, e.rounds)
        assertEquals(Phase.INTRO, e.phase)
    }

    @Test
    fun `pausing freezes timers and taps`() {
        val e = engine()
        e.paused = true
        e.run(10_000)
        assertEquals(Phase.INTRO, e.phase)
        e.paused = false
        e.begin()
        e.paused = true
        e.addRep()
        assertEquals(0, e.reps)
    }

    @Test
    fun `the phrase list covers everything a workout says`() {
        val e = engine(rounds = 2)
        e.begin(); e.addRep(); e.skip(); e.skip(); e.nextRound(); e.skip(); e.skip()
        e.restartRound(); e.begin(); e.addRep(); e.skip(); e.skip()
        e.oneMoreRound(); e.skip(); e.skip(); e.finish()
        val known = workoutPhrases(steps, 2)
        assertEquals(emptyList<String>(), cues.said.filter { it !in known })
    }

    @Test
    fun `speaks Estonian when the voice can, with the right case after numbers`() {
        val et = WorkoutEngine(steps, 2, restSec = 60, delaySec = 5, cues = cues, voiceEt = true).also { it.start() }
        assertEquals("Seeria 1. Sõudmine, 2 kordust", cues.said.last())
        et.begin(); et.addRep(); et.skip(); et.skip()
        assertEquals("Seeria 1 tehtud. Puhkus.", cues.said.last())
        assertEquals("Kiik, 1 kordus", introPhrase(1, false, Step(Exercise.SWINGS, 1), et = true))
        et.nextRound(); et.finish()
        val known = workoutPhrases(steps, 2, et = true)
        assertEquals(emptyList<String>(), cues.said.filter { it !in known })
    }

    @Test
    fun `a round with every exercise skipped does not count and offers a restart`() {
        val e = engine()
        e.skip(); e.skip()
        // No rest and no next round: the rating screen, with the round still to do.
        assertEquals(Phase.RATING, e.phase)
        assertTrue(e.skippedRound)
        assertEquals(0, e.roundsDone)
        assertEquals(roundSkippedPhrase(1), cues.said.last())
        e.restartRound()
        assertEquals(Phase.INTRO, e.phase)
        assertEquals(1, e.round)
        assertFalse(e.skippedRound)
        // Doing something in it makes it count.
        e.begin(); e.addRep(); e.skip(); e.skip()
        assertEquals(Phase.REST, e.phase)
        assertEquals(1, e.roundsDone)
    }

    @Test
    fun `ending early is not complete`() {
        val e = engine()
        e.begin(); e.addRep()
        e.finish()
        assertEquals(Phase.RATING, e.phase)
        assertFalse(e.complete)
        assertEquals(0, e.roundsDone)
    }
}

class LogTest {
    private val zone = ZoneId.of("UTC")
    private val day = 86_400_000L
    private val noon = 1_800_000_000_000L - (1_800_000_000_000L % day) + day / 2

    private fun entry(daysAgo: Int, difficulty: Int?, rounds: Int = 5, planned: Int = 5) =
        LogEntry("x$daysAgo", noon - daysAgo * day, rounds, planned, 100, 30, difficulty)

    // noon is Friday 15 January 2027 (UTC); its week runs Monday 11 to Sunday 17.
    private fun week(weeksAgo: Int) = listOf(4, 3, 1, 0).map { entry(7 * weeksAgo + it, 3) } // Mon, Tue, Thu, Fri

    @Test
    fun `counts training days this week`() {
        assertEquals(2, daysThisWeek(listOf(entry(0, 3), entry(1, 3), entry(1, 3), entry(5, 3)), noon, zone))
        assertFalse(doneToday(listOf(entry(1, 3)), noon, zone))
    }

    @Test
    fun `a workout with no finished round is not a training day`() {
        assertEquals(1, daysThisWeek(listOf(entry(0, 3, rounds = 0), entry(1, 3)), noon, zone))
        assertEquals(3, weekStreak(week(3) + week(2) + week(1) + week(0).map { it.copy(rounds = 0) }, noon, 4, zone))
    }

    @Test
    fun `week streak counts weeks at the goal and ignores rest days`() {
        val log = week(3) + week(2) + week(1) + listOf(entry(4, 3)) // this week: 1 day so far
        assertEquals(3, weekStreak(log, noon, 4, zone))
        assertEquals(0, weekStreak(log, noon, 5, zone))
        // Reaching the goal this week extends the run.
        assertEquals(4, weekStreak(week(3) + week(2) + week(1) + week(0), noon, 4, zone))
        // A missed week ends it.
        assertEquals(1, weekStreak(week(3) + week(1), noon, 4, zone))
    }

    @Test
    fun `suggests a round after three easy complete workouts at the current level`() {
        val easy = listOf(entry(2, 2), entry(1, 1), entry(0, 2))
        assertTrue(shouldSuggestRound(easy, 5))
        assertFalse(shouldSuggestRound(easy, 6))
        assertFalse(shouldSuggestRound(easy.dropLast(1), 5))
        assertFalse(shouldSuggestRound(listOf(entry(2, 2), entry(1, 4), entry(0, 2)), 5))
        assertFalse(shouldSuggestRound(listOf(entry(2, 1), entry(1, 1), entry(0, 1, rounds = 3)), 5))
        assertFalse(shouldSuggestRound(listOf(entry(2, 1), entry(1, null), entry(0, 1)), 5))
    }
}

package com.kbflow.watch

import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.math.PI
import kotlin.math.cos

class MotionCounterTest {
    private val cfg = MotionConfig(Channel.AX, 300.0, lo = -2.0, hi = 3.0, minRepMs = 1100)

    /** Feeds a 50 Hz signal and returns the number of reps counted. */
    private fun count(config: MotionConfig, seconds: Double, signal: (Double) -> Double): Int {
        val counter = MotionCounter(config)
        var reps = 0
        var t = 0L
        while (t < seconds * 1000) {
            if (counter.add(t, signal(t / 1000.0))) reps++
            t += 20
        }
        return reps
    }

    /** Starts high, dips and returns once every [period] seconds. */
    private fun wave(period: Double, low: Double = -6.0, high: Double = 7.0) =
        { t: Double -> low + (high - low) * (1 + cos(2 * PI * t / period)) / 2 }

    @Test
    fun `counts one rep per cycle`() {
        assertEquals(10, count(cfg, 28.0, wave(2.7)))
        assertEquals(5, count(cfg, 23.5, wave(4.6)))
    }

    @Test
    fun `ignores movement that does not reach both thresholds`() {
        assertEquals(0, count(cfg, 20.0, wave(2.7, low = 0.0, high = 7.0)))
        assertEquals(0, count(cfg, 20.0) { 5.0 })
    }

    @Test
    fun `smoothing swallows short spikes`() {
        // A 60 ms jolt to -30 once a second (half a second in), on top of a steady high signal.
        assertEquals(0, count(cfg, 20.0) { t -> if (Math.round(t * 1000) % 1000 in 500..559) -30.0 else 5.0 })
    }

    @Test
    fun `does not count faster than the minimum rep time`() {
        // Cycles of 0.8 s are faster than this exercise can be done.
        val n = count(cfg.copy(tauMs = 50.0), 16.0, wave(0.8))
        assertEquals(true, n <= 16.0 / 1.1 + 1)
    }

    @Test
    fun `picks the configured axis`() {
        val counter = MotionCounter(MotionConfig(Channel.GY, 300.0, -1.0, 1.0, 700))
        var reps = 0
        var t = 0L
        while (t < 18_000) {
            val v = (3 * cos(2 * PI * t / 1700.0)).toFloat()
            if (counter.add(t, 0f, 0f, 0f, 0f, v, 0f)) reps++
            t += 20
        }
        assertEquals(10, reps)
    }

    @Test
    fun `every sensor-counted exercise has sane thresholds`() {
        for ((exercise, c) in MOTION) {
            assertEquals("$exercise lo < hi", true, c.lo < c.hi)
            assertEquals("$exercise min rep", true, c.minRepMs in 500..3000)
        }
        assertEquals(Exercise.entries.toSet(), MOTION.keys)
    }

    @Test
    fun `countOnLow credits the rep on the way down`() {
        val counter = MotionCounter(cfg.copy(countOnLow = true))
        val signal = wave(2.7)
        val times = mutableListOf<Long>()
        var t = 0L
        while (t < 27_000) {
            if (counter.add(t, signal(t / 1000.0))) times += t
            t += 20
        }
        assertEquals(10, times.size)
        // The first dip bottoms out at 1.35 s; the rep is credited around then, not at 2.7 s.
        assertEquals(true, times[0] in 900..1700)
    }
}

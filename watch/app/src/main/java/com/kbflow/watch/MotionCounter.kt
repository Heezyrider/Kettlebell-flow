package com.kbflow.watch

/** Which sensor axis an exercise is counted on: accelerometer (m/s², includes gravity) or gyroscope (rad/s). */
enum class Channel { AX, AY, AZ, GX, GY, GZ }

/**
 * How one exercise is counted from the wrist. The chosen axis is smoothed
 * (time constant [tauMs]) and a rep is counted each time it comes back up
 * into the hi zone (>= [hi]) after having been in the lo zone (<= [lo]), or,
 * with [countOnLow], each time it drops into the lo zone coming from hi.
 */
data class MotionConfig(
    val channel: Channel,
    val tauMs: Double,
    val lo: Double,
    val hi: Double,
    val minRepMs: Long,
    val countOnLow: Boolean = false,
)

/**
 * Derived from recordings of 10 reps of each exercise with the watch on the
 * left wrist (see RecScreen). Each replays to exactly 10, and still does with
 * the thresholds shifted 15% of the signal range either way.
 *
 * Push-ups: the hand is planted but the wrist still tilts as the forearm
 * leans; that tilt is counted at the bottom of each rep, which caught the
 * first rep of the recording where counting at the top did not.
 *
 * To retune: record the exercise again and pick lo/hi about 30% in from the
 * 10th and 90th percentile of the smoothed axis.
 */
val MOTION: Map<Exercise, MotionConfig> = mapOf(
    Exercise.SWINGS to MotionConfig(Channel.GY, 300.0, -0.97, 1.03, 700),
    Exercise.CLEANS to MotionConfig(Channel.AX, 300.0, -7.90, -4.21, 1100),
    Exercise.CURLS to MotionConfig(Channel.AX, 300.0, -2.26, 3.22, 1100),
    Exercise.TRICEPS to MotionConfig(Channel.AX, 300.0, -0.33, 4.56, 1300),
    Exercise.PULLOVERS to MotionConfig(Channel.AZ, 300.0, -2.04, 2.24, 1800),
    Exercise.HALOS to MotionConfig(Channel.AY, 300.0, -3.61, 1.95, 1100),
    Exercise.ROWS to MotionConfig(Channel.AX, 300.0, -8.90, -7.45, 900),
    Exercise.SQUATS to MotionConfig(Channel.AX, 150.0, 7.37, 9.67, 900),
    Exercise.PUSHUPS to MotionConfig(Channel.AY, 300.0, -3.3, -1.3, 900, countOnLow = true),
)

/** Counts reps from a stream of sensor samples. Plain Kotlin, so it can be unit-tested. */
class MotionCounter(private val cfg: MotionConfig) {
    private var smooth = Double.NaN
    private var lastT = 0L
    private var zone = 0 // -1 lo, +1 hi, 0 not established yet
    private var pending = 0
    private var pendingSince = 0L
    private var lastRep = Long.MIN_VALUE / 2

    /** Feed one sample: time in ms and the six sensor values. Returns true when it completes a rep. */
    fun add(tMs: Long, ax: Float, ay: Float, az: Float, gx: Float, gy: Float, gz: Float): Boolean {
        val x = when (cfg.channel) {
            Channel.AX -> ax
            Channel.AY -> ay
            Channel.AZ -> az
            Channel.GX -> gx
            Channel.GY -> gy
            Channel.GZ -> gz
        }.toDouble()
        return add(tMs, x)
    }

    fun add(tMs: Long, x: Double): Boolean {
        if (smooth.isNaN()) {
            smooth = x
        } else {
            val dt = (tMs - lastT).coerceIn(1, 200).toDouble()
            smooth += dt / (cfg.tauMs + dt) * (x - smooth)
        }
        lastT = tMs

        val z = if (smooth <= cfg.lo) -1 else if (smooth >= cfg.hi) 1 else 0
        if (z == 0 || z == zone) {
            pending = 0
            return false
        }
        // A zone only counts once the signal has stayed in it for a moment.
        if (pending != z) {
            pending = z
            pendingSince = tMs
        }
        if (tMs - pendingSince < (if (zone == 0) SETTLE_MS else DWELL_MS)) return false
        pending = 0
        val previous = zone
        zone = z
        if (previous == 0 || z != (if (cfg.countOnLow) -1 else 1)) return false
        if (tMs - lastRep < cfg.minRepMs) return false
        lastRep = tMs
        return true
    }

    private companion object {
        const val DWELL_MS = 100L
        const val SETTLE_MS = 300L
    }
}

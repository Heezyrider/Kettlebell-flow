package com.kbflow.watch

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min

/**
 * Animated stick figures (original artwork, drawn in code). Same keyframes as
 * the phone app: coordinates in a 120-wide box with the ground at y = 110.
 */
private class Pose(
    val head: Offset,
    val neck: Offset,
    val hip: Offset,
    /** elbow, hand per arm */
    val arms: List<Pair<Offset, Offset>>,
    /** knee, foot per leg */
    val legs: List<Pair<Offset, Offset>>,
    val bell: Offset?,
)

private fun o(x: Int, y: Int) = Offset(x.toFloat(), y.toFloat())
private fun limb(ax: Int, ay: Int, bx: Int, by: Int) = o(ax, ay) to o(bx, by)

private val STAND = listOf(limb(57, 87, 55, 108), limb(61, 87, 64, 108))
private val FRONT = listOf(limb(54, 88, 50, 108), limb(66, 88, 70, 108))
private val HINGE = listOf(limb(59, 88, 55, 108), limb(62, 88, 63, 108))

private fun standing(elbow: Offset, hand: Offset, bell: Offset) =
    Pose(o(60, 22), o(60, 34), o(60, 66), listOf(elbow to hand), STAND, bell)

private val FIGURES: Map<Exercise, List<Pose>> = mapOf(
    Exercise.PUSHUPS to listOf(
        Pose(o(21, 54), o(31, 61), o(69, 76), listOf(limb(32, 84, 32, 107)), listOf(limb(89, 91, 108, 106)), null),
        Pose(o(20, 87), o(31, 92), o(69, 96), listOf(limb(45, 82, 32, 107)), listOf(limb(89, 101, 108, 106)), null),
    ),
    Exercise.SQUATS to listOf(
        Pose(o(60, 18), o(60, 30), o(60, 62), listOf(limb(48, 46, 56, 40), limb(72, 46, 64, 40)), listOf(limb(52, 85, 48, 108), limb(68, 85, 72, 108)), o(60, 46)),
        Pose(o(60, 42), o(60, 54), o(60, 82), listOf(limb(48, 70, 56, 64), limb(72, 70, 64, 64)), listOf(limb(38, 86, 46, 108), limb(82, 86, 74, 108)), o(60, 70)),
    ),
    Exercise.CURLS to listOf(
        Pose(o(60, 18), o(60, 30), o(60, 64), listOf(limb(61, 48, 65, 66)), STAND, o(66, 73)),
        Pose(o(60, 18), o(60, 30), o(60, 64), listOf(limb(61, 48, 79, 50)), STAND, o(85, 52)),
        Pose(o(60, 18), o(60, 30), o(60, 64), listOf(limb(61, 48, 73, 35)), STAND, o(78, 31)),
    ),
    Exercise.TRICEPS to listOf(
        standing(o(64, 17), o(64, 1), o(64, -6)),
        standing(o(64, 17), o(52, 6), o(47, 2)),
        standing(o(64, 17), o(49, 21), o(45, 27)),
    ),
    Exercise.ROWS to listOf(
        Pose(o(91, 45), o(82, 52), o(50, 68), listOf(limb(83, 68, 84, 84)), HINGE, o(84, 91)),
        Pose(o(91, 45), o(82, 52), o(50, 68), listOf(limb(69, 52, 78, 66)), HINGE, o(78, 73)),
    ),
    Exercise.SWINGS to listOf(
        Pose(o(82, 42), o(74, 50), o(48, 70), listOf(limb(64, 64, 53, 78)), HINGE, o(47, 83)),
        Pose(o(71, 28), o(66, 38), o(53, 67), listOf(limb(76, 49, 87, 60)), HINGE, o(92, 65)),
        Pose(o(58, 19), o(58, 30), o(58, 64), listOf(limb(73, 31, 89, 31)), HINGE, o(96, 31)),
    ),
    Exercise.CLEANS to listOf(
        Pose(o(77, 35), o(70, 44), o(50, 70), listOf(limb(71, 60, 70, 76)), HINGE, o(70, 83)),
        Pose(o(65, 24), o(62, 34), o(55, 66), listOf(limb(72, 46, 68, 61)), HINGE, o(68, 68)),
        Pose(o(58, 19), o(58, 30), o(58, 64), listOf(limb(63, 47, 67, 33)), HINGE, o(73, 37)),
    ),
    Exercise.PULLOVERS to listOf(
        standing(o(64, 17), o(49, 21), o(45, 27)),
        standing(o(64, 17), o(64, 1), o(64, -6)),
        standing(o(74, 28), o(76, 12), o(79, 6)),
        standing(o(64, 50), o(70, 40), o(75, 43)),
    ),
    Exercise.HALOS to listOf(
        Pose(o(60, 26), o(60, 38), o(60, 68), listOf(limb(45, 44, 56, 31), limb(75, 44, 64, 31)), FRONT, o(60, 27)),
        Pose(o(60, 26), o(60, 38), o(60, 68), listOf(limb(50, 26, 70, 14), limb(80, 34, 77, 18)), FRONT, o(77, 12)),
        Pose(o(60, 26), o(60, 38), o(60, 68), listOf(limb(46, 24, 57, 10), limb(74, 24, 63, 10)), FRONT, o(60, 6)),
        Pose(o(60, 26), o(60, 38), o(60, 68), listOf(limb(40, 34, 43, 18), limb(70, 26, 50, 14)), FRONT, o(43, 12)),
    ),
)

private fun mix(a: Offset, b: Offset, t: Float) = Offset(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)

/** Loops through the movement of [exercise]. */
@Composable
fun StickFigure(exercise: Exercise, modifier: Modifier = Modifier, body: Color = Dash.cream, bell: Color = Dash.orange) {
    val frames = FIGURES.getValue(exercise)
    val loop = exercise == Exercise.HALOS
    val transition = rememberInfiniteTransition(label = "figure")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(if (loop) 2600 else 2000, easing = LinearEasing), RepeatMode.Restart),
        label = "phase",
    )
    Canvas(modifier) {
        val last = frames.size - 1
        // Halos circle round and round; everything else plays out and back like a rep.
        val pos = if (loop) phase * frames.size else ((1 - cos(phase * 2 * PI.toFloat())) / 2) * last
        val i = min(pos.toInt(), if (loop) last else last - 1)
        drawPose(frames[i], frames[(i + 1) % frames.size], pos - i, body, bell)
    }
}

private fun DrawScope.drawPose(a: Pose, b: Pose, t: Float, body: Color, bellColor: Color) {
    // Source box: x 0..120, y -14..116.
    val scale = min(size.width / 120f, size.height / 130f)
    val dx = (size.width - 120f * scale) / 2
    val dy = (size.height - 130f * scale) / 2 + 14f * scale
    fun p(v: Offset) = Offset(dx + v.x * scale, dy + v.y * scale)
    val w = 4.2f * scale

    drawLine(Dash.dim, p(Offset(6f, 110f)), p(Offset(114f, 110f)), 2.5f * scale, StrokeCap.Round)

    val neck = p(mix(a.neck, b.neck, t))
    val hip = p(mix(a.hip, b.hip, t))
    a.legs.forEachIndexed { k, leg ->
        val knee = p(mix(leg.first, b.legs[k].first, t))
        val foot = p(mix(leg.second, b.legs[k].second, t))
        drawLine(body, hip, knee, w, StrokeCap.Round)
        drawLine(body, knee, foot, w, StrokeCap.Round)
    }
    drawLine(body, neck, hip, w, StrokeCap.Round)
    val head = p(mix(a.head, b.head, t))
    drawCircle(Dash.background, 7f * scale, head)
    drawCircle(body, 7f * scale, head, style = Stroke(w))

    if (a.bell != null && b.bell != null) {
        val c = p(mix(a.bell, b.bell, t))
        drawCircle(bellColor, 5.6f * scale, Offset(c.x, c.y + 0.5f * scale))
        drawArc(
            bellColor, 180f, 180f, false,
            topLeft = Offset(c.x - 3.4f * scale, c.y - 10f * scale),
            size = Size(6.8f * scale, 8f * scale),
            style = Stroke(2.6f * scale, cap = StrokeCap.Round),
        )
    }
    a.arms.forEachIndexed { k, arm ->
        val elbow = p(mix(arm.first, b.arms[k].first, t))
        val hand = p(mix(arm.second, b.arms[k].second, t))
        drawLine(body, neck, elbow, w, StrokeCap.Round)
        drawLine(body, elbow, hand, w, StrokeCap.Round)
    }
}

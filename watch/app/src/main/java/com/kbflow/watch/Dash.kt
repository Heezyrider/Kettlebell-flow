package com.kbflow.watch

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/**
 * Kronograaf tokens: the same values as :root in src/style.css (DESIGN.md has
 * the table). Graphite case, smoked dial, cream lettering, one orange hand.
 */
object Dash {
    val case = Color(0xFF100C0A)
    val deep = Color(0xFF080504)
    val dial = Color(0xFF1C1714)
    val raised = Color(0xFF26201C)
    val line = Color(0xFF3E3630)
    val text = Color(0xFFF1E7D2)
    val muted = Color(0xFFAA9C8A)
    val hand = Color(0xFFFF7C0D)
    val lume = Color(0xFFE8D89B)
    val red = Color(0xFFF14F43)
    val flash = Color(0xFFFFECC1)

    /** Tektur: numerals, exercise names, dial lettering. */
    val display = FontFamily(
        Font(R.font.tektur_regular, FontWeight.Normal),
        Font(R.font.tektur_bold, FontWeight.Bold),
    )

    /** Red Hat Mono: labels, readouts, body text. */
    val textFont = FontFamily(
        Font(R.font.redhatmono_regular, FontWeight.Normal),
        Font(R.font.redhatmono_semibold, FontWeight.SemiBold),
    )

    // Older names, kept as aliases until every watch screen is rebuilt.
    val background = case
    val panel = dial
    val orange = hand
    val glow = lume
    val dim = line
    val cream = text
}

/** The gauge leaves a gap at the bottom, like a speedometer: 270° starting bottom-left. */
private const val GAUGE_START = 135f
private const val GAUGE_SWEEP = 270f

/** Small engraved-style caption. */
@Composable
fun Label(text: String, modifier: Modifier = Modifier, size: TextUnit = 11.sp, color: Color = Dash.muted, maxLines: Int = 1) {
    BasicText(
        text.uppercase(),
        modifier,
        style = TextStyle(color = color, fontSize = size, fontWeight = FontWeight.SemiBold, fontFamily = Dash.textFont, letterSpacing = 0.6.sp, textAlign = TextAlign.Center),
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis,
    )
}

/** Instrument numerals. */
@Composable
fun Digits(text: String, size: TextUnit, modifier: Modifier = Modifier, color: Color = Dash.cream) {
    BasicText(
        text,
        modifier,
        style = TextStyle(color = color, fontSize = size, fontWeight = FontWeight.Normal, fontFamily = Dash.display, textAlign = TextAlign.Center),
        maxLines = 1,
    )
}

@Composable
fun Pill(
    text: String,
    modifier: Modifier = Modifier,
    primary: Boolean = false,
    danger: Boolean = false,
    height: Dp = 40.dp,
    /** Grey with an orange edge: the main act on a screen where filled orange belongs elsewhere (Resume, Go). */
    edge: Boolean = false,
    textSize: TextUnit = 13.sp,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(50)
    Box(
        modifier
            .height(height)
            .clip(shape)
            .background(if (primary) Dash.orange else Dash.panel)
            .border(1.5.dp, if (primary || edge) Dash.orange else if (danger) Dash.red else Dash.dim, shape)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Label(text, size = textSize, color = if (primary) Dash.background else if (danger) Dash.red else Dash.cream)
    }
}

@Composable
fun RoundButton(
    text: String,
    size: Dp,
    modifier: Modifier = Modifier,
    textSize: TextUnit = 20.sp,
    filled: Boolean = false,
    onClick: () -> Unit,
) {
    Box(
        modifier
            .size(size)
            .clip(CircleShape)
            .background(if (filled) Dash.orange else Dash.panel)
            .border(1.5.dp, Dash.orange, CircleShape)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Digits(text, textSize, color = if (filled) Dash.background else Dash.orange)
    }
}

/** "ROUNDS  −  5  +" row. */
@Composable
fun StepperRow(label: String, value: String, onMinus: () -> Unit, onPlus: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
        RoundButton("−", 38.dp, onClick = onMinus)
        androidx.compose.foundation.layout.Column(Modifier.width(78.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Label(label, size = 9.sp)
            Digits(value, 20.sp)
        }
        RoundButton("+", 38.dp, onClick = onPlus)
    }
}

private fun DrawScope.rimPoint(angleDeg: Float, radius: Float): Offset {
    val a = angleDeg * PI.toFloat() / 180f
    return Offset(center.x + radius * cos(a), center.y + radius * sin(a))
}

/** Fine scale marks around the dial, purely decorative. */
private fun DrawScope.scaleMarks(radius: Float) {
    val marks = 54
    for (i in 0..marks) {
        val angle = GAUGE_START + GAUGE_SWEEP * i / marks
        val long = i % 6 == 0
        drawLine(
            if (long) Dash.muted else Dash.dim,
            rimPoint(angle, radius - (if (long) 7.dp.toPx() else 4.dp.toPx())),
            rimPoint(angle, radius),
            (if (long) 1.6.dp else 1.dp).toPx(),
        )
    }
}

/**
 * Rep gauge: one block per target rep around the rim, lit as reps are done,
 * with a red marker at the current position.
 */
@Composable
fun RepGauge(done: Int, target: Int, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val width = 9.dp.toPx()
        val radius = size.minDimension / 2 - width / 2 - 3.dp.toPx()
        val n = target.coerceIn(1, 60)
        val gap = if (n > 30) 1.2f else 3f
        val seg = GAUGE_SWEEP / n
        val box = androidx.compose.ui.geometry.Size(radius * 2, radius * 2)
        val topLeft = Offset(center.x - radius, center.y - radius)
        for (i in 0 until n) {
            drawArc(
                if (i < done) (if (i == done - 1) Dash.glow else Dash.orange) else Dash.dim,
                GAUGE_START + seg * i + gap / 2, seg - gap, false, topLeft, box, style = Stroke(width),
            )
        }
        scaleMarks(radius - width)
        val marker = GAUGE_START + seg * done.coerceIn(0, n)
        drawLine(Dash.red, rimPoint(marker, radius - width * 1.6f), rimPoint(marker, radius + width / 2), 2.5.dp.toPx(), StrokeCap.Round)
    }
}

/** Timer gauge that drains like a fuel needle: [fraction] 1 = full, 0 = empty. */
@Composable
fun TimerGauge(fraction: Float, modifier: Modifier = Modifier) {
    Canvas(modifier) {
        val width = 7.dp.toPx()
        val radius = size.minDimension / 2 - width / 2 - 3.dp.toPx()
        val box = androidx.compose.ui.geometry.Size(radius * 2, radius * 2)
        val topLeft = Offset(center.x - radius, center.y - radius)
        val f = fraction.coerceIn(0f, 1f)
        drawArc(Dash.dim, GAUGE_START, GAUGE_SWEEP, false, topLeft, box, style = Stroke(width, cap = StrokeCap.Round))
        if (f > 0f) drawArc(Dash.orange, GAUGE_START, GAUGE_SWEEP * f, false, topLeft, box, style = Stroke(width, cap = StrokeCap.Round))
        scaleMarks(radius - width)
        val marker = GAUGE_START + GAUGE_SWEEP * f
        drawLine(Dash.red, rimPoint(marker, radius - width * 2f), rimPoint(marker, radius + width / 2), 2.5.dp.toPx(), StrokeCap.Round)
    }
}

package com.kbflow.watch

import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private enum class RecStage { PICK, COUNTDOWN, RECORDING, REPS }

/** Longest single recording; keeps one upload well under the database's size limit. */
private const val MAX_RECORD_MS = 150_000L

/**
 * Records the wrist's motion during a set of one exercise, so rep counters
 * can be built from real data: pick an exercise, do the reps after the beep,
 * double-tap when done, confirm how many reps it was.
 */
@Composable
fun RecScreen(store: Store, client: SyncClient, coach: Coach, onBack: () -> Unit) {
    val context = LocalContext.current
    val recorder = remember { MotionRecorder(context) }
    val recStore = remember { RecStore(context, store.syncPrefs) }
    val scope = rememberCoroutineScope()

    var stage by remember { mutableStateOf(RecStage.PICK) }
    var exercise by remember { mutableStateOf(Exercise.SWINGS) }
    var wrist by remember { mutableStateOf(recStore.wrist) }
    var pending by remember { mutableIntStateOf(recStore.pending) }
    var note by remember { mutableStateOf("") }
    var countdown by remember { mutableIntStateOf(3) }
    var elapsedSec by remember { mutableIntStateOf(0) }
    var capture by remember { mutableStateOf<Capture?>(null) }
    var reps by remember { mutableIntStateOf(10) }

    val upload: () -> Unit = {
        if (pending > 0) {
            note = "uploading"
            scope.launch {
                pending = withContext(Dispatchers.IO) { recStore.uploadAll(client) }
                note = if (pending == 0) "all uploaded" else "upload failed · $pending waiting"
            }
        }
    }
    val finish: () -> Unit = {
        if (stage == RecStage.RECORDING) {
            capture = recorder.stop()
            coach.stepDone()
            stage = RecStage.REPS
        }
    }

    LaunchedEffect(Unit) { upload() }
    DisposableEffect(Unit) { onDispose { recorder.stop() } }

    // Back steps out of whatever is in progress, discarding it.
    BackHandler {
        when (stage) {
            RecStage.PICK -> onBack()
            RecStage.RECORDING -> finish()
            else -> {
                recorder.stop()
                stage = RecStage.PICK
            }
        }
    }

    LaunchedEffect(stage) {
        if (stage == RecStage.COUNTDOWN) {
            for (s in 3 downTo 1) {
                countdown = s
                coach.countdownTick()
                delay(1000)
            }
            recorder.start()
            coach.go()
            elapsedSec = 0
            stage = RecStage.RECORDING
        } else if (stage == RecStage.RECORDING) {
            val start = SystemClock.elapsedRealtime()
            while (true) {
                delay(250)
                val ms = SystemClock.elapsedRealtime() - start
                elapsedSec = (ms / 1000).toInt()
                if (ms >= MAX_RECORD_MS) finish()
            }
        }
    }

    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        when (stage) {
            RecStage.PICK -> ScalingLazyColumn(
                modifier = Modifier.fillMaxSize(),
                state = rememberScalingLazyListState(),
                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 30.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                item { Label("record motion", size = 12.sp, color = Dash.orange) }
                item { Label("code", size = 9.sp) }
                item { Digits(recStore.key.chunked(4).joinToString(" "), 20.sp, color = Dash.orange) }
                if (note.isNotEmpty()) item { Label(note, size = 9.sp, color = Dash.cream, maxLines = 2) }
                if (pending > 0) item { Pill("Upload $pending waiting", Modifier.fillMaxWidth(), height = 34.dp, onClick = upload) }
                item {
                    Pill("Watch on $wrist wrist", Modifier.fillMaxWidth(), height = 34.dp) {
                        wrist = if (wrist == "left") "right" else "left"
                        recStore.wrist = wrist
                    }
                }
                if (!recorder.available) item { Label("no motion sensor found", size = 10.sp, color = Dash.red) }
                item { Label("pick an exercise", Modifier.padding(top = 4.dp), size = 9.sp) }
                items(Exercise.entries.toList()) { ex ->
                    Pill(ex.title, Modifier.fillMaxWidth(), height = 36.dp) {
                        exercise = ex
                        note = ""
                        stage = RecStage.COUNTDOWN
                    }
                }
            }

            RecStage.COUNTDOWN -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Label(exercise.title, size = 12.sp, color = Dash.orange)
                Digits(countdown.toString(), 64.sp, color = Dash.orange)
                Label("get in position", size = 10.sp)
                Label("start after the long beep", size = 9.sp)
            }

            RecStage.RECORDING -> Box(
                Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures(onDoubleTap = { finish() }) },
                contentAlignment = Alignment.Center,
            ) {
                TimerGauge(1f - elapsedSec * 1000f / MAX_RECORD_MS, Modifier.fillMaxSize())
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Label("recording", size = 10.sp, color = Dash.red)
                    Label(exercise.title, size = 12.sp, color = Dash.orange)
                    Digits(formatTime(elapsedSec), 44.sp)
                    Label("double-tap when done", size = 9.sp)
                }
            }

            RecStage.REPS -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Label("how many reps was that?", size = 9.sp, color = Dash.orange)
                StepperRow("reps", reps.toString(), onMinus = { reps = (reps - 1).coerceAtLeast(1) }, onPlus = { reps = (reps + 1).coerceAtMost(99) })
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Pill("Discard", danger = true, height = 34.dp) { stage = RecStage.PICK }
                    Pill("Save", primary = true, height = 34.dp) {
                        capture?.let { recStore.save(exercise, reps, it) }
                        capture = null
                        pending = recStore.pending
                        stage = RecStage.PICK
                        upload()
                    }
                }
            }
        }
    }
}

package com.kbflow.watch

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.PowerManager
import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

private enum class Screen { HOME, WORKOUT, LINK, CODE, ENTRY, REC }

@Composable
fun App(store: Store, coach: Coach) {
    var screen by remember { mutableStateOf(Screen.HOME) }
    var config by remember { mutableStateOf(store.loadConfig()) }
    // The language follows the phone (synced with the config); the voice follows when it can.
    I18n.use(config.language)
    LaunchedEffect(I18n.et) { coach.useLanguage(I18n.et) }
    var log by remember { mutableStateOf(store.loadLog()) }
    var editingId by remember { mutableStateOf<String?>(null) }

    // Sync with the phone app (absent until a Firebase project is configured).
    val client = remember { if (FirebaseConfig.enabled) SyncClient(store.syncPrefs) else null }
    val scope = rememberCoroutineScope()
    var linked by remember { mutableStateOf(client?.linked == true) }
    var syncing by remember { mutableStateOf(false) }
    var syncNote by remember { mutableStateOf("") }
    var linkError by remember { mutableStateOf("") }
    val clock = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }

    val runSync: () -> Unit = {
        if (client != null && client.linked && !syncing) {
            syncing = true
            scope.launch {
                runCatching { withContext(Dispatchers.IO) { client.sync(store.loadLog()) } }
                    .onSuccess { result ->
                        store.saveLog(result.log)
                        log = result.log
                        result.config?.let {
                            val merged = it.copy(sensor = config.sensor)
                            config = merged
                            store.saveConfig(merged)
                        }
                        syncNote = ""
                    }
                    .onFailure { syncNote = tr("sync failed") }
                syncing = false
            }
        }
    }
    LaunchedEffect(Unit) { runSync() }

    val saveLog: (List<LogEntry>) -> Unit = { next ->
        val sorted = next.sortedBy { it.at }
        store.saveLog(sorted)
        log = sorted
        runSync()
    }

    val syncStatus = when {
        client == null -> null
        !linked -> ""
        syncing -> tr("syncing")
        syncNote.isNotEmpty() -> syncNote
        client.lastSync > 0 -> syncedText(clock.format(Date(client.lastSync)))
        else -> tr("not synced yet")
    }

    Box(Modifier.fillMaxSize().background(Dash.background)) {
        when (screen) {
            Screen.HOME -> HomeScreen(
                coach = coach,
                config = config,
                log = log,
                syncStatus = syncStatus,
                onConfig = {
                    config = it
                    store.saveConfig(it)
                },
                onStart = { screen = Screen.WORKOUT },
                onEntry = {
                    editingId = it
                    screen = Screen.ENTRY
                },
                onLink = {
                    linkError = ""
                    screen = Screen.LINK
                },
                onSync = runSync,
                onShowCode = { screen = Screen.CODE },
                onRecord = { screen = Screen.REC },
            )

            Screen.WORKOUT -> WorkoutScreen(config, coach) { entry ->
                if (entry != null) saveLog(log + entry)
                screen = Screen.HOME
            }

            Screen.LINK -> LinkFace(
                error = linkError,
                onSubmit = { code ->
                    if (client != null) {
                        linkError = tr("checking")
                        scope.launch {
                            val ok = withContext(Dispatchers.IO) { runCatching { client.join(code) }.getOrDefault(false) }
                            if (ok) {
                                linked = true
                                screen = Screen.HOME
                                runSync()
                            } else {
                                linkError = tr("wrong or expired code")
                            }
                        }
                    }
                },
                onBack = { screen = Screen.HOME },
            )

            Screen.CODE -> if (client != null) {
                CodeFace(client) { screen = Screen.HOME }
            } else {
                LaunchedEffect(Unit) { screen = Screen.HOME }
            }

            Screen.REC -> if (client != null) {
                RecScreen(store, client, coach) { screen = Screen.HOME }
            } else {
                LaunchedEffect(Unit) { screen = Screen.HOME }
            }

            Screen.ENTRY -> {
                val entry = log.firstOrNull { it.id == editingId }
                if (entry == null) {
                    LaunchedEffect(Unit) { screen = Screen.HOME }
                } else {
                    EntryFace(
                        entry = entry,
                        onRate = { rating ->
                            client?.noteEdited(entry.id)
                            saveLog(log.map { if (it.id == entry.id) it.copy(difficulty = rating, updatedAt = System.currentTimeMillis()) else it })
                        },
                        onDelete = {
                            client?.noteDeleted(entry.id)
                            saveLog(log.filter { it.id != entry.id })
                            screen = Screen.HOME
                        },
                        onBack = { screen = Screen.HOME },
                    )
                }
            }
        }
    }
}

/** Shows a code for a new phone's "Join with a code": it then gets this watch's whole log. */
@Composable
private fun CodeFace(client: SyncClient, onBack: () -> Unit) {
    var code by remember { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        val c = withContext(Dispatchers.IO) { runCatching { client.createCode() }.getOrNull() }
        if (c == null) failed = true else code = c
    }
    BackHandler(onBack = onBack)
    Column(Modifier.fillMaxSize().padding(horizontal = 18.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Label(tr("on the phone: Join with a code"), size = 9.sp, maxLines = 2)
        when {
            failed -> Label(tr("no connection, try again"), size = 10.sp, color = Dash.orange)
            code == null -> Label("…", size = 12.sp)
            else -> Digits(code ?: "", 22.sp, color = Dash.orange)
        }
        Label(tr("valid 10 minutes"), size = 9.sp)
        Pill(tr("Done"), Modifier.padding(top = 8.dp).fillMaxWidth(), height = 34.dp, onClick = onBack)
    }
}

/** Keypad for the 6-digit code the phone shows under "Link a device". */
@Composable
private fun LinkFace(error: String, onSubmit: (String) -> Unit, onBack: () -> Unit) {
    var code by remember { mutableStateOf("") }
    fun press(key: Char) {
        when (key) {
            '<' -> code = code.dropLast(1)
            '>' -> if (code.length == 6) onSubmit(code)
            else -> if (code.length < 6) code += key
        }
    }
    BackHandler(onBack = onBack)
    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Label(error.ifEmpty { tr("code from phone") }, size = 9.sp, color = if (error.isEmpty()) Dash.muted else Dash.orange)
        Digits(code.padEnd(6, '·'), 20.sp, color = Dash.orange)
        for (row in listOf("123", "456", "789", "<0>")) {
            Row(Modifier.padding(top = 3.dp), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                for (key in row) {
                    val label = when (key) {
                        '<' -> "⌫"
                        '>' -> "OK"
                        else -> key.toString()
                    }
                    RoundButton(label, 34.dp, textSize = if (key == '>') 12.sp else 16.sp) { press(key) }
                }
            }
        }
    }
}

/** Two pills in a row on the lower part of the round face: Estonian words run longer, so a size smaller. */
private val compactPill get() = if (I18n.et) 11.sp else 13.sp

/** One log entry: change the rating or delete it. */
@Composable
private fun EntryFace(entry: LogEntry, onRate: (Int) -> Unit, onDelete: () -> Unit, onBack: () -> Unit) {
    var confirmDelete by remember { mutableStateOf(false) }
    val dateFormat = remember { SimpleDateFormat(shortDatePattern(), I18n.locale) }
    BackHandler(onBack = onBack)
    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Label(dateFormat.format(Date(entry.at)), size = 11.sp, color = Dash.orange)
        Label(roundsRepsText(entry.rounds, entry.plannedRounds, entry.reps), size = 9.sp, maxLines = 2)
        for (row in 0..1) {
            Row(Modifier.padding(top = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (col in 1..3) {
                    val value = row * 3 + col
                    RoundButton(value.toString(), 38.dp, filled = entry.difficulty == value) { onRate(value) }
                }
            }
        }
        Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Pill(tr("Back"), height = 30.dp, textSize = compactPill, onClick = onBack)
            Pill(tr(if (confirmDelete) "Sure?" else "Delete"), danger = true, height = 30.dp, textSize = compactPill) {
                if (confirmDelete) onDelete()
                confirmDelete = true
            }
        }
    }
}

/* ---------- home ---------- */

@Composable
private fun HomeScreen(
    coach: Coach,
    config: Config,
    log: List<LogEntry>,
    /** null = sync not configured, "" = not linked yet, otherwise the status line. */
    syncStatus: String?,
    onConfig: (Config) -> Unit,
    onStart: () -> Unit,
    onEntry: (String) -> Unit,
    onLink: () -> Unit,
    onSync: () -> Unit,
    onShowCode: () -> Unit,
    onRecord: () -> Unit,
) {
    val now = System.currentTimeMillis()
    // Consistency in weeks at the weekly goal, as on the phone: rest days never break it.
    val streak = weekStreak(log, now, config.weekGoal)
    val thisWeek = daysThisWeek(log, now)
    val today = doneToday(log, now)
    val canStart = config.steps.any { it.enabled }
    // Render the voice lines for this workout while the watch is idle on this screen.
    val voiceEt = coach.speaksEstonian
    val phrases = remember(config, voiceEt) { workoutPhrases(config.steps, config.rounds, voiceEt) }
    LaunchedEffect(phrases) {
        delay(1500) // let a burst of setting changes settle first
        coach.prepare(phrases)
    }
    // Progress of that rendering; a buzz and beep tell you when it is finished.
    val voice by produceState(coach.readiness(phrases), phrases) {
        var wasReady = value.first >= value.second
        while (true) {
            delay(500)
            value = coach.readiness(phrases)
            val ready = value.first >= value.second
            if (ready && !wasReady) coach.readyCue()
            wasReady = ready
        }
    }
    val voiceReady = voice.first >= voice.second
    val dateFormat = remember { SimpleDateFormat(shortDatePattern(), I18n.locale) }
    val context = LocalContext.current
    val version = remember { runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull() ?: "?" }

    ScalingLazyColumn(
        modifier = Modifier.fillMaxSize(),
        state = rememberScalingLazyListState(),
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 30.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        item { Label("KB Flow", size = 13.sp, color = Dash.orange) }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Digits(streak.toString(), 30.sp, color = Dash.orange)
                Spacer(Modifier.width(8.dp))
                Column {
                    Label(streakText(streak, config.weekGoal), size = 10.sp)
                    Label(
                        if (today) tr("done today") else thisWeekText(thisWeek, config.weekGoal),
                        size = 10.sp,
                        color = if (today) Dash.lume else Dash.muted,
                    )
                }
            }
        }
        if (shouldSuggestRound(log, config.rounds, config.sequenceId)) {
            item {
                Pill(moreRoundsText(config.rounds + 1), Modifier.fillMaxWidth()) {
                    onConfig(config.copy(rounds = config.rounds + 1))
                }
            }
        }
        item {
            Pill(tr("Start"), Modifier.fillMaxWidth(), primary = voiceReady, height = 52.dp) { if (canStart) onStart() }
        }
        item {
            Label(
                if (voiceReady) tr("voice ready") else preparingVoiceText(voice.first, voice.second),
                size = 9.sp,
                color = if (voiceReady) Dash.orange else Dash.muted,
                maxLines = 2,
            )
        }
        item {
            StepperRow(tr("rounds"), config.rounds.toString(),
                onMinus = { onConfig(config.copy(rounds = (config.rounds - 1).coerceAtLeast(1))) },
                onPlus = { onConfig(config.copy(rounds = (config.rounds + 1).coerceAtMost(30))) })
        }
        item {
            StepperRow(tr("rest"), formatTime(config.restSec),
                onMinus = { onConfig(config.copy(restSec = (config.restSec - 15).coerceAtLeast(30))) },
                onPlus = { onConfig(config.copy(restSec = (config.restSec + 15).coerceAtMost(300))) })
        }
        item {
            StepperRow(tr("preview"), "${config.delaySec}s",
                onMinus = { onConfig(config.copy(delaySec = (config.delaySec - 1).coerceAtLeast(3))) },
                onPlus = { onConfig(config.copy(delaySec = (config.delaySec + 1).coerceAtMost(10))) })
        }
        item {
            Pill(tr(if (config.sensor) "Sensor counting on" else "Sensor counting off"), Modifier.fillMaxWidth(), height = 34.dp) {
                onConfig(config.copy(sensor = !config.sensor))
            }
        }
        item { Label(tr("exercises · tap to skip"), Modifier.padding(top = 6.dp), size = 9.sp, maxLines = 2) }
        items(config.steps.size) { index ->
            val step = config.steps[index]
            ExerciseRow(step) {
                onConfig(config.copy(steps = config.steps.mapIndexed { i, s -> if (i == index) s.copy(enabled = !s.enabled) else s }))
            }
        }
        if (syncStatus != null) {
            item { Label(tr("phone sync"), Modifier.padding(top = 6.dp), size = 9.sp) }
            if (syncStatus.isEmpty()) {
                item { Pill(tr("Link phone"), Modifier.fillMaxWidth(), onClick = onLink) }
            } else {
                item { Pill(syncStatus, Modifier.fillMaxWidth(), height = 34.dp, onClick = onSync) }
                // A new phone joins this watch's log with this code (the old phone may be gone).
                item { Pill(tr("Link a new phone"), Modifier.fillMaxWidth(), height = 34.dp, onClick = onShowCode) }
            }
        }
        if (syncStatus != null) {
            item { Pill("Record motion", Modifier.fillMaxWidth(), height = 34.dp, onClick = onRecord) }
        }
        item { Label(tr("log · tap to edit"), Modifier.padding(top = 6.dp), size = 9.sp, maxLines = 2) }
        if (log.isEmpty()) {
            item { Label(tr("no workouts yet"), size = 10.sp) }
        }
        item { Label(buildText(version), Modifier.padding(top = 6.dp), size = 8.sp) }
        items(log.takeLast(7).reversed()) { entry ->
            Column(Modifier.fillMaxWidth().clickable { onEntry(entry.id) }.padding(vertical = 3.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Label(dateFormat.format(Date(entry.at)) + if (entry.source == "phone") " · " + tr("phone") else "", size = 10.sp, color = Dash.cream)
                Label(
                    roundsRepsText(entry.rounds, entry.plannedRounds, entry.reps) + " · " + (entry.difficulty?.let { "$it/6" } ?: "–"),
                    size = 9.sp,
                    maxLines = 2,
                )
            }
        }
    }
}

@Composable
private fun ExerciseRow(step: Step, onToggle: () -> Unit) {
    val shape = RoundedCornerShape(50)
    Row(
        Modifier
            .fillMaxWidth()
            .height(36.dp)
            .clip(shape)
            .background(Dash.panel)
            .border(1.5.dp, if (step.enabled) Dash.orange else Dash.dim, shape)
            .clickable(onClick = onToggle)
            .padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Digits(step.reps.toString(), 14.sp, Modifier.width(24.dp), color = if (step.enabled) Dash.orange else Dash.dim)
        Label(step.exercise.label(), Modifier.weight(1f), size = 11.sp, color = if (step.enabled) Dash.cream else Dash.muted)
        Label(tr(if (step.enabled) "on" else "skip"), size = 9.sp, color = if (step.enabled) Dash.orange else Dash.muted)
    }
}

/* ---------- workout ---------- */

@Composable
private fun WorkoutScreen(config: Config, coach: Coach, onFinish: (LogEntry?) -> Unit) {
    val engine = remember { WorkoutEngine(config.steps, config.rounds, config.restSec, config.delaySec, coach, coach.speaksEstonian).also { it.start() } }
    // The engine is plain Kotlin; this counter makes Compose redraw after each tick or action.
    var frame by remember { mutableIntStateOf(0) }
    val act: (() -> Unit) -> Unit = { block ->
        block()
        frame++
    }

    LaunchedEffect(engine) {
        var last = SystemClock.elapsedRealtime()
        while (true) {
            delay(100)
            val now = SystemClock.elapsedRealtime()
            engine.tick(now - last)
            last = now
            frame++
        }
    }

    // The display is kept on by the activity; this keeps the processor awake too,
    // so timers and counting carry on even if the screen does get switched off.
    val context = LocalContext.current
    DisposableEffect(Unit) {
        val lock = (context.getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kbflow:workout")
        runCatching { lock.acquire(3 * 60 * 60 * 1000L) }
        onDispose { runCatching { if (lock.isHeld) lock.release() } }
    }

    // Rep counting from the wrist: while an exercise that has a motion counter is
    // active, every sensor sample goes through it, and a detected rep is a +1.
    DisposableEffect(Unit) {
        val manager = context.getSystemService(SensorManager::class.java)
        var counter: MotionCounter? = null
        var counterFor = -1
        var gx = 0f
        var gy = 0f
        var gz = 0f
        val listener = object : SensorEventListener {
            override fun onSensorChanged(event: SensorEvent) {
                val v = event.values
                if (event.sensor.type == Sensor.TYPE_GYROSCOPE) {
                    gx = v[0]
                    gy = v[1]
                    gz = v[2]
                    return
                }
                if (engine.phase != Phase.ACTIVE || engine.paused) {
                    counterFor = -1
                    return
                }
                // A fresh counter for each exercise of each round.
                val key = engine.round * 1000 + engine.stepIdx
                if (key != counterFor) {
                    counterFor = key
                    counter = MOTION[engine.step.exercise]?.let { MotionCounter(it) }
                }
                if (counter?.add(event.timestamp / 1_000_000, v[0], v[1], v[2], gx, gy, gz) == true) act { engine.addRep() }
            }

            override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
        }
        if (config.sensor && manager != null) {
            manager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { manager.registerListener(listener, it, SensorManager.SENSOR_DELAY_GAME) }
            manager.getDefaultSensor(Sensor.TYPE_GYROSCOPE)?.let { manager.registerListener(listener, it, SensorManager.SENSOR_DELAY_GAME) }
        }
        onDispose { manager?.unregisterListener(listener) }
    }

    val save: (Int?) -> Unit = { difficulty ->
        onFinish(
            if (engine.totalReps > 0) {
                LogEntry(
                    UUID.randomUUID().toString(), System.currentTimeMillis(), engine.roundsDone, engine.rounds,
                    engine.totalReps, engine.minutes, difficulty, config.sequenceId, config.sequenceName,
                )
            } else null,
        )
    }

    // The back button opens the menu; on the rating screen it skips the rating.
    BackHandler {
        if (engine.phase == Phase.RATING) save(null) else act { engine.paused = !engine.paused }
    }

    // Reading the counter subscribes this composable to engine updates.
    @Suppress("UNUSED_VARIABLE")
    val redraw = frame
    val phase = engine.phase
    val seconds = ((engine.timerMs + 999) / 1000).toInt()
    val fraction = engine.timerMs.toFloat() / engine.timerTotalMs
    val position = positionText(engine.round, engine.rounds, engine.stepIdx + 1, engine.steps.size)

    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        when (phase) {
            Phase.INTRO -> IntroFace(engine.step, seconds, fraction, position, onStart = { act { engine.begin() } }, onMenu = { act { engine.paused = true } })
            Phase.ACTIVE, Phase.TRANSITION -> ActiveFace(
                engine.step, engine.reps, phase == Phase.TRANSITION, position,
                sensor = config.sensor && MOTION.containsKey(engine.step.exercise),
                onRep = { act { engine.addRep() } }, onMenu = { act { engine.paused = true } },
            )
            Phase.REST -> RestFace(seconds, fraction, engine.round + 1, engine.rounds,
                onMore = { act { engine.addRest(30) } }, onGo = { act { engine.nextRound() } }, onFinish = { act { engine.finish() } })
            Phase.RATING -> RatingFace(
                engine.roundsDone, engine.rounds, engine.totalReps,
                skippedRound = if (engine.skippedRound) engine.round else null,
                onRate = { save(it) }, onSkip = { save(null) }, onMore = { act { engine.oneMoreRound() } },
                onRestart = { act { engine.restartRound() } },
            )
        }
        if (engine.paused) {
            MenuFace(
                phase,
                onResume = { act { engine.paused = false } },
                onSkip = { act { engine.paused = false; engine.skip() } },
                onDone = { act { engine.paused = false; engine.completeStep() } },
                onEnd = { if (engine.totalReps > 0) act { engine.finish() } else onFinish(null) },
            )
        }
    }
}

@Composable
private fun IntroFace(step: Step, seconds: Int, fraction: Float, position: String, onStart: () -> Unit, onMenu: () -> Unit) {
    Box(
        Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures(onTap = { onStart() }, onLongPress = { onMenu() }) },
        contentAlignment = Alignment.Center,
    ) {
        TimerGauge(fraction, Modifier.fillMaxSize())
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Label(step.exercise.label(), Modifier.width(130.dp), size = 12.sp, color = Dash.orange, maxLines = 2)
            Row(verticalAlignment = Alignment.CenterVertically) {
                StickFigure(step.exercise, Modifier.size(78.dp))
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Digits(seconds.toString(), 38.sp, color = Dash.orange)
                    Label("× ${step.reps}", size = 13.sp, color = Dash.cream)
                }
            }
            Label(tr("tap to start"), size = 8.sp)
        }
        Label(position, Modifier.align(Alignment.BottomCenter).padding(bottom = 10.dp), size = 9.sp)
    }
}

@Composable
private fun ActiveFace(step: Step, reps: Int, done: Boolean, position: String, sensor: Boolean, onRep: () -> Unit, onMenu: () -> Unit) {
    Box(
        Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures(onTap = { onRep() }, onLongPress = { onMenu() }) },
        contentAlignment = Alignment.Center,
    ) {
        RepGauge(reps, step.reps, Modifier.fillMaxSize())
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Label(step.exercise.label(), Modifier.width(120.dp), size = 11.sp, color = Dash.orange, maxLines = 2)
            Digits(reps.toString(), 70.sp, color = if (done) Dash.orange else Dash.cream)
            Label(ofRepsText(step.reps), size = 12.sp, color = Dash.cream)
            Label(tr(if (sensor) "sensor counts · tap +1" else "tap +1 · hold menu"), Modifier.padding(top = 2.dp), size = 8.sp, color = if (sensor) Dash.orange else Dash.muted)
        }
        Label(position, Modifier.align(Alignment.BottomCenter).padding(bottom = 10.dp), size = 9.sp)
    }
}

@Composable
private fun RestFace(seconds: Int, fraction: Float, nextRound: Int, rounds: Int, onMore: () -> Unit, onGo: () -> Unit, onFinish: () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        TimerGauge(fraction, Modifier.fillMaxSize())
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Label(tr("rest"), size = 12.sp, color = Dash.orange)
            Digits(formatTime(seconds), 44.sp)
            Label(nextRoundText(nextRound, rounds), size = 9.sp)
            Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Pill(plusSecondsText(30), height = 34.dp, onClick = onMore)
                // Grey with an orange edge, like Start now on the phone's rest screen.
                Pill(tr("Go"), edge = true, height = 34.dp, onClick = onGo)
            }
            // Finish used to sit on the round-done screen, which is gone now that rest starts by itself.
            // Cream with a grey edge, never red: ending is a choice, not a danger (DESIGN.md, Rest).
            Pill(tr("Finish"), Modifier.padding(top = 4.dp), height = 30.dp, onClick = onFinish)
        }
    }
}

@Composable
private fun RatingFace(
    roundsDone: Int, rounds: Int, reps: Int, skippedRound: Int?,
    onRate: (Int) -> Unit, onSkip: () -> Unit, onMore: () -> Unit, onRestart: () -> Unit,
) {
    // Nothing counted: nothing to rate or log. Restart the skipped round, or leave.
    if (reps == 0) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Label(if (skippedRound != null) roundSkippedText(skippedRound) else tr("nothing counted"), size = 11.sp, color = Dash.muted)
            Label(tr("not logged"), size = 9.sp)
            if (skippedRound != null) Pill(tr("Restart round"), edge = true, height = 34.dp, onClick = onRestart)
            Pill(tr("Leave"), height = 30.dp, onClick = onSkip)
        }
        return
    }
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Label(if (skippedRound != null) roundSkippedRateText(skippedRound) else tr("how hard?  1 easy · 6 max"), size = 9.sp, color = Dash.orange, maxLines = 2)
        for (row in 0..1) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (col in 1..3) {
                    val value = row * 3 + col
                    RoundButton(value.toString(), 44.dp) { onRate(value) }
                }
            }
        }
        Label(roundsRepsText(roundsDone, rounds, reps), size = 9.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            // After a skipped round the offer is to do that round, not to add one.
            if (skippedRound != null) Pill(tr("Restart"), height = 28.dp, textSize = compactPill, onClick = onRestart) else Pill(tr("+1 round"), height = 28.dp, textSize = compactPill, onClick = onMore)
            Pill(tr("Skip"), height = 28.dp, textSize = compactPill, onClick = onSkip)
        }
    }
}

@Composable
private fun MenuFace(phase: Phase, onResume: () -> Unit, onSkip: () -> Unit, onDone: () -> Unit, onEnd: () -> Unit) {
    Box(Modifier.fillMaxSize().background(Dash.background).pointerInput(Unit) { detectTapGestures { } }, contentAlignment = Alignment.Center) {
        Column(
            Modifier.fillMaxWidth(0.74f).verticalScroll(rememberScrollState()).padding(vertical = 26.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Label(tr("paused"), size = 11.sp, color = Dash.orange)
            Pill(tr("Resume"), Modifier.fillMaxWidth(), edge = true, onClick = onResume)
            if (phase == Phase.ACTIVE) Pill(tr("Done"), Modifier.fillMaxWidth(), onClick = onDone)
            if (phase == Phase.ACTIVE || phase == Phase.INTRO) Pill(tr("Skip exercise"), Modifier.fillMaxWidth(), onClick = onSkip)
            Pill(tr("End workout"), Modifier.fillMaxWidth(), onClick = onEnd)
        }
    }
}

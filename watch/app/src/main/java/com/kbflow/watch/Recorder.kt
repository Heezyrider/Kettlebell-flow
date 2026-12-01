package com.kbflow.watch

import android.content.Context
import android.content.SharedPreferences
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import org.json.JSONObject
import java.io.File
import java.security.SecureRandom
import kotlin.math.roundToInt

/** Raw motion of one recorded set. */
class Capture(val data: String, val samples: Int, val durationMs: Long)

/**
 * Records the wrist's motion: accelerometer (including gravity) and gyroscope
 * at about 50 samples a second. One text row per accelerometer sample:
 *
 *   t,ax,ay,az,gx,gy,gz
 *
 * t in ms from the start, acceleration in cm/s², rotation in 0.01 rad/s.
 */
class MotionRecorder(context: Context) : SensorEventListener {
    private val manager: SensorManager? = context.getSystemService(SensorManager::class.java)
    private val accel: Sensor? = manager?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val gyro: Sensor? = manager?.getDefaultSensor(Sensor.TYPE_GYROSCOPE)
    private val rows = StringBuilder()
    private var startNs = 0L
    private var lastMs = 0L
    private var samples = 0
    private var gx = 0f
    private var gy = 0f
    private var gz = 0f

    val available: Boolean get() = manager != null && accel != null

    fun start() {
        rows.setLength(0)
        startNs = 0
        lastMs = 0
        samples = 0
        manager?.registerListener(this, accel, SensorManager.SENSOR_DELAY_GAME)
        gyro?.let { manager?.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME) }
    }

    fun stop(): Capture {
        manager?.unregisterListener(this)
        return Capture(rows.toString(), samples, lastMs)
    }

    override fun onSensorChanged(event: SensorEvent) {
        val v = event.values
        if (event.sensor.type == Sensor.TYPE_GYROSCOPE) {
            gx = v[0]
            gy = v[1]
            gz = v[2]
            return
        }
        if (startNs == 0L) startNs = event.timestamp
        lastMs = (event.timestamp - startNs) / 1_000_000
        rows.append(lastMs).append(',')
            .append((v[0] * 100).roundToInt()).append(',')
            .append((v[1] * 100).roundToInt()).append(',')
            .append((v[2] * 100).roundToInt()).append(',')
            .append((gx * 100).roundToInt()).append(',')
            .append((gy * 100).roundToInt()).append(',')
            .append((gz * 100).roundToInt()).append('\n')
        samples++
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
}

/**
 * Recordings waiting to be uploaded, plus the "recording code" that names
 * where they are uploaded to. The code is what you pass on so the recordings
 * can be read; it gives access to nothing else.
 */
class RecStore(context: Context, private val prefs: SharedPreferences) {
    private val dir = File(context.filesDir, "rec").apply { mkdirs() }
    private val version: String = runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull() ?: "?"

    val key: String
        get() {
            prefs.getString("recKey", null)?.let { return it }
            val alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
            val random = SecureRandom()
            val fresh = (1..8).map { alphabet[random.nextInt(alphabet.length)] }.joinToString("")
            prefs.edit().putString("recKey", fresh).apply()
            return fresh
        }

    var wrist: String
        get() = prefs.getString("recWrist", "left") ?: "left"
        set(value) = prefs.edit().putString("recWrist", value).apply()

    val pending: Int get() = dir.listFiles()?.size ?: 0

    fun save(exercise: Exercise, reps: Int, capture: Capture) {
        val at = System.currentTimeMillis()
        val id = "${exercise.id}-$at"
        val json = JSONObject()
            .put("id", id).put("exercise", exercise.id).put("reps", reps).put("wrist", wrist).put("at", at)
            .put("durationMs", capture.durationMs).put("samples", capture.samples)
            .put("device", Build.MODEL ?: "").put("app", version)
            .put("data", capture.data)
        File(dir, "$id.json").writeText(json.toString())
    }

    /** Uploads everything waiting; returns how many are still waiting. Call off the main thread. */
    fun uploadAll(client: SyncClient): Int {
        for (file in dir.listFiles().orEmpty().sortedBy { it.name }) {
            val json = runCatching { JSONObject(file.readText()) }.getOrNull()
            if (json == null) {
                file.delete()
                continue
            }
            if (runCatching { client.saveRecording(key, json) }.isSuccess) file.delete() else break
        }
        return pending
    }
}

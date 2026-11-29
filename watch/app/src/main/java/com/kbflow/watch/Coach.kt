package com.kbflow.watch

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.VibrationEffect
import android.os.Vibrator
import android.speech.tts.TextToSpeech
import java.util.Locale
import kotlin.math.PI
import kotlin.math.sin

/**
 * Voice, beeps and vibration. Every channel is optional: a watch on silent still buzzes.
 *
 * The watch speaker is tiny and shares the case with the vibration motor, so
 * the three are kept apart: while the voice is talking, countdown and rep
 * beeps are dropped and vibration is kept to the short rep tick.
 */
class Coach(context: Context) : Cues, TextToSpeech.OnInitListener {
    private val tts = TextToSpeech(context.applicationContext, this)
    private var ready = false
    private var pending: String? = null
    private val vibrator: Vibrator? = context.getSystemService(Vibrator::class.java)

    private val media = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    private val tickTone = tone(660.0 to 70)
    private val repTone = tone(880.0 to 70)
    private val goTone = tone(1175.0 to 300)
    private val doneTone = tone(988.0 to 110, 1319.0 to 220)

    /**
     * Pre-rendered sine beeps with soft edges, played from memory. (The
     * system ToneGenerator stuttered on the watch.)
     */
    private fun tone(vararg notes: Pair<Double, Int>): AudioTrack? = runCatching {
        val rate = 22050
        val fade = rate / 200 // 5 ms in and out, so beeps do not click
        val pcm = notes.flatMap { (freq, ms) ->
            val n = rate * ms / 1000
            List(n) { i ->
                val envelope = minOf(1.0, i / fade.toDouble(), (n - 1 - i) / fade.toDouble())
                (sin(2 * PI * freq * i / rate) * envelope * 0.8 * Short.MAX_VALUE).toInt().toShort()
            }
        }.toShortArray()
        AudioTrack.Builder()
            .setAudioAttributes(media)
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(rate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build(),
            )
            .setBufferSizeInBytes(pcm.size * 2)
            .setTransferMode(AudioTrack.MODE_STATIC)
            .build()
            .also { it.write(pcm, 0, pcm.size) }
    }.getOrNull()

    private fun play(track: AudioTrack?) {
        track ?: return
        runCatching {
            track.stop()
            track.reloadStaticData()
            track.play()
        }
    }

    private val speaking: Boolean get() = ready && runCatching { tts.isSpeaking }.getOrDefault(false)

    override fun onInit(status: Int) {
        ready = status == TextToSpeech.SUCCESS
        if (ready) {
            runCatching {
                tts.language = Locale.US
                tts.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build(),
                )
            }
            pending?.let { say(it) }
        }
        pending = null
    }

    override fun say(text: String) {
        if (!ready) {
            pending = text
            return
        }
        runCatching { tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "kbflow") }
    }

    private fun buzz(ms: Long) {
        runCatching { vibrator?.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)) }
    }

    override fun countdownTick() {
        if (speaking) return
        play(tickTone)
        buzz(30)
    }

    override fun go() {
        play(goTone)
        if (!speaking) buzz(200)
    }

    override fun rep() {
        if (!speaking) play(repTone)
        buzz(45)
    }

    override fun stepDone() {
        play(doneTone)
        buzz(250)
    }

    fun release() {
        runCatching { tts.stop(); tts.shutdown() }
        listOf(tickTone, repTone, goTone, doneTone).forEach { runCatching { it?.release() } }
    }
}

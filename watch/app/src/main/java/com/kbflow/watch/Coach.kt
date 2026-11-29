package com.kbflow.watch

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.VibrationEffect
import android.os.Vibrator
import android.speech.tts.TextToSpeech
import java.util.Locale

/** Voice, beeps and vibration. Every channel is optional: a watch on silent still buzzes. */
class Coach(context: Context) : Cues, TextToSpeech.OnInitListener {
    private val tts = TextToSpeech(context.applicationContext, this)
    private var ready = false
    private var pending: String? = null
    private val tone = runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 90) }.getOrNull()
    private val vibrator: Vibrator? = context.getSystemService(Vibrator::class.java)

    override fun onInit(status: Int) {
        ready = status == TextToSpeech.SUCCESS
        if (ready) {
            runCatching { tts.language = Locale.US }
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

    private fun beep(type: Int, ms: Int) {
        runCatching { tone?.startTone(type, ms) }
    }

    private fun buzz(ms: Long) {
        runCatching { vibrator?.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)) }
    }

    override fun countdownTick() {
        beep(ToneGenerator.TONE_PROP_BEEP, 80)
        buzz(30)
    }

    override fun go() {
        beep(ToneGenerator.TONE_PROP_BEEP2, 250)
        buzz(220)
    }

    override fun rep() {
        beep(ToneGenerator.TONE_PROP_BEEP, 60)
        buzz(45)
    }

    override fun stepDone() {
        beep(ToneGenerator.TONE_PROP_ACK, 220)
        buzz(280)
    }

    fun release() {
        runCatching { tts.stop(); tts.shutdown() }
        runCatching { tone?.release() }
    }
}

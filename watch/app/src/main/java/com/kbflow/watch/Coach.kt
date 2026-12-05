package com.kbflow.watch

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.ToneGenerator
import android.os.VibrationEffect
import android.os.Vibrator
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.io.File
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * Voice, beeps and vibration. Every channel is optional: a watch on silent still buzzes.
 *
 * Speech synthesised live on the watch breaks up while the app is drawing,
 * so every phrase a workout can say is rendered to a small audio file ahead
 * of time ([prepare]) and simply played back during the workout. A phrase
 * that is not rendered yet falls back to live speech.
 *
 * The watch speaker shares the case with the vibration motor, so while the
 * voice is talking the countdown and rep beeps are dropped and long buzzes
 * are held back.
 */
class Coach(context: Context) : Cues {
    private val app = context.applicationContext
    private val dir = File(app.cacheDir, "speech").apply { mkdirs() }
    private val queued = ConcurrentHashMap.newKeySet<String>()

    private val speechAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()

    private val player = MediaPlayer()
    private val tone = runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 90) }.getOrNull()
    private val vibrator: Vibrator? = app.getSystemService(Vibrator::class.java)

    private val renderListener = object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) {}

        override fun onDone(utteranceId: String?) {
            utteranceId ?: return
            File(dir, "$utteranceId.tmp").renameTo(File(dir, "$utteranceId.wav"))
        }

        @Deprecated("Deprecated in Java")
        override fun onError(utteranceId: String?) {
            utteranceId ?: return
            File(dir, "$utteranceId.tmp").delete()
            queued.remove(utteranceId)
        }
    }

    private val estonian = Locale("et", "EE")
    private var wantEstonian = false

    /**
     * True when the voice speaks Estonian: the app is in Estonian and the watch has an Estonian voice.
     * Otherwise the voice stays in English, as on the phone, so an English voice never reads Estonian.
     */
    var speaksEstonian by mutableStateOf(false)
        private set

    /** Follows the app's language; called whenever it may have changed. */
    fun useLanguage(et: Boolean) {
        if (et == wantEstonian) return
        wantEstonian = et
        applyLanguage()
    }

    private fun localeFor(tts: TextToSpeech): Locale =
        if (wantEstonian && runCatching { tts.isLanguageAvailable(estonian) >= TextToSpeech.LANG_AVAILABLE }.getOrDefault(false)) estonian
        else Locale.US

    private fun applyLanguage() {
        if (liveReady) runCatching { live.language = localeFor(live) }
        if (rendererReady) {
            val locale = localeFor(renderer)
            val changed = runCatching { renderer.voice?.locale?.language != locale.language }.getOrDefault(true)
            if (changed) {
                // Phrases queued for the other language would be rendered in the wrong voice: drop them.
                // The home screen asks for the new language's phrases straight after.
                runCatching { renderer.stop() }
                queued.clear()
            }
            runCatching { renderer.language = locale }
            speaksEstonian = locale == estonian
        }
    }

    /** Speaks immediately; only used for phrases that have no file yet. */
    private lateinit var live: TextToSpeech
    private var liveReady = false
    private var pendingSay: String? = null

    /** Renders phrases to files in the background. */
    private lateinit var renderer: TextToSpeech
    private var rendererReady = false
    private var pendingRender: List<String> = emptyList()

    init {
        live = TextToSpeech(app) { status ->
            liveReady = status == TextToSpeech.SUCCESS
            if (liveReady) {
                runCatching { live.setAudioAttributes(speechAttributes) }
                applyLanguage()
                pendingSay?.let { say(it) }
            }
            pendingSay = null
        }
        renderer = TextToSpeech(app) { status ->
            rendererReady = status == TextToSpeech.SUCCESS
            if (rendererReady) {
                runCatching { renderer.setOnUtteranceProgressListener(renderListener) }
                applyLanguage()
                prepare(pendingRender)
            }
            pendingRender = emptyList()
        }
    }

    private fun key(text: String): String = text.hashCode().toUInt().toString(16)

    private fun fileFor(text: String): File = File(dir, "${key(text)}.wav")

    /** Renders the given phrases to audio files so they can be played back without stutter. */
    fun prepare(phrases: List<String>) {
        if (!rendererReady) {
            pendingRender = phrases
            return
        }
        // Keep the cache from growing forever when reps and rounds change.
        runCatching {
            val files = dir.listFiles().orEmpty()
            if (files.size > 150) {
                val keep = phrases.map { "${key(it)}.wav" }.toSet()
                files.filter { it.name !in keep }.forEach { it.delete() }
            }
        }
        for (text in phrases.distinct()) {
            val id = key(text)
            if (fileFor(text).exists() || !queued.add(id)) continue
            runCatching { renderer.synthesizeToFile(text, null, File(dir, "$id.tmp"), id) }
        }
    }

    /** How many of these phrases are rendered and ready to play: (ready, total). */
    fun readiness(phrases: List<String>): Pair<Int, Int> {
        val distinct = phrases.distinct()
        return distinct.count { fileFor(it).let { f -> f.exists() && f.length() > 44 } } to distinct.size
    }

    /** "The voice is ready" signal on the home screen. */
    fun readyCue() {
        beep(ToneGenerator.TONE_PROP_ACK, 150)
        buzz(150)
    }

    private val speaking: Boolean
        get() = runCatching { player.isPlaying }.getOrDefault(false) ||
            (liveReady && runCatching { live.isSpeaking }.getOrDefault(false))

    override fun say(text: String) {
        val file = fileFor(text)
        if (file.exists() && file.length() > 44) {
            val played = runCatching {
                if (liveReady) live.stop()
                player.reset()
                player.setAudioAttributes(speechAttributes)
                player.setDataSource(file.path)
                player.prepare()
                player.start()
            }.isSuccess
            if (played) return
        }
        if (!liveReady) {
            pendingSay = text
            return
        }
        runCatching { live.speak(text, TextToSpeech.QUEUE_FLUSH, null, "live") }
    }

    private fun beep(type: Int, ms: Int) {
        runCatching { tone?.startTone(type, ms) }
    }

    private fun buzz(ms: Long) {
        runCatching { vibrator?.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE)) }
    }

    override fun countdownTick() {
        if (speaking) return
        beep(ToneGenerator.TONE_PROP_BEEP, 80)
        buzz(30)
    }

    override fun go() {
        beep(ToneGenerator.TONE_PROP_BEEP2, 250)
        if (!speaking) buzz(200)
    }

    override fun rep() {
        if (!speaking) beep(ToneGenerator.TONE_PROP_BEEP, 60)
        buzz(45)
    }

    override fun stepDone() {
        beep(ToneGenerator.TONE_PROP_ACK, 220)
        buzz(250)
    }

    fun release() {
        runCatching { live.stop(); live.shutdown() }
        runCatching { renderer.stop(); renderer.shutdown() }
        runCatching { player.release() }
        runCatching { tone?.release() }
    }
}

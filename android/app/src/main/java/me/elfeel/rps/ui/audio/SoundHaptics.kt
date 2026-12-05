package me.elfeel.rps.ui.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import androidx.compose.runtime.staticCompositionLocalOf
import me.elfeel.rps.data.SessionStore
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

val LocalSoundHaptics = staticCompositionLocalOf<SoundHaptics?> { null }

class SoundHaptics(context: Context, private val store: SessionStore) : AutoCloseable {
    enum class Cue(val duration: Double, val hapticMs: Long, val strength: Int) {
        GEM(0.39, 20, 85),
        CARD_SLAM(0.23, 55, 190),
        WHEEL_TICK(0.052, 10, 70),
        COIN_CASCADE(0.62, 32, 115),
        EXPLOSION(0.43, 125, 225)
    }

    private val appContext = context.applicationContext
    @Suppress("DEPRECATION")
    private val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        appContext.getSystemService(VibratorManager::class.java)?.defaultVibrator
    } else {
        appContext.getSystemService(Vibrator::class.java)
    }
    private val executor = Executors.newSingleThreadExecutor()
    private val tracks = mutableMapOf<Cue, AudioTrack>()
    private var closed = false
    val muted = store.muted

    @Synchronized
    fun setMuted(value: Boolean) {
        if (closed) return
        store.setMuted(value)
        if (value) executor.execute { tracks.values.forEach { track -> runCatching { track.stop() } } }
    }

    @Synchronized
    fun play(cue: Cue) {
        if (closed) return
        vibrate(cue)
        if (muted.value) return
        executor.execute {
            if (!muted.value) runCatching {
                val track = tracks.getOrPut(cue) { createTrack(cue) }
                if (track.playState != AudioTrack.PLAYSTATE_STOPPED) track.stop()
                track.reloadStaticData()
                track.play()
            }
        }
    }

    fun gemChime() = play(Cue.GEM)
    fun cardSlam() = play(Cue.CARD_SLAM)
    fun wheelTick() = play(Cue.WHEEL_TICK)
    fun coinCascade() = play(Cue.COIN_CASCADE)
    fun explosion() = play(Cue.EXPLOSION)

    @Suppress("DEPRECATION")
    private fun vibrate(cue: Cue) {
        val motor = vibrator?.takeIf { it.hasVibrator() } ?: return
        val effect = VibrationEffect.createOneShot(cue.hapticMs, cue.strength)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            motor.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH))
        } else if (Settings.System.getInt(appContext.contentResolver, Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) != 0) {
            motor.vibrate(effect, ATTRIBUTES)
        }
    }

    @Synchronized
    override fun close() {
        if (closed) return
        closed = true
        executor.execute {
            tracks.values.forEach { it.release() }
            tracks.clear()
        }
        executor.shutdown()
    }

    private fun createTrack(cue: Cue): AudioTrack {
        val samples = synthesize(cue)
        val track = AudioTrack.Builder()
            .setAudioAttributes(ATTRIBUTES)
            .setAudioFormat(
                AudioFormat.Builder().setSampleRate(SAMPLE_RATE)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build()
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(samples.size * Short.SIZE_BYTES)
            .build()
        if (track.write(samples, 0, samples.size) != samples.size) {
            track.release()
            error("Could not buffer sound cue")
        }
        return track
    }

    private fun synthesize(cue: Cue): ShortArray {
        val noise = Random(cue.ordinal)
        return ShortArray((cue.duration * SAMPLE_RATE).toInt()) { sample ->
            val t = sample.toDouble() / SAMPLE_RATE
            val wave = when (cue) {
                Cue.GEM -> notes(t, GEM_NOTES, 0.051, 0.16)
                Cue.CARD_SLAM -> {
                    val thump = sin(TAU * (102 * t - 72 * t * t)) * exp(-24 * t)
                    val click = (2 * noise.nextDouble() - 1) * exp(-91 * t)
                    thump * 0.68 + click * 0.24
                }
                Cue.WHEEL_TICK ->
                    (sin(TAU * 1830 * t) * 0.28 + sin(TAU * 710 * t) * 0.17) * exp(-118 * t)
                Cue.COIN_CASCADE -> notes(t, COIN_NOTES, 0.056, 0.24)
                Cue.EXPLOSION -> {
                    val rumble = sin(TAU * (87 * t - 79 * t * t)) * exp(-8 * t)
                    val grit = (2 * noise.nextDouble() - 1) * exp(-14 * t)
                    0.52 * rumble + 0.35 * grit
                }
            }
            val edge = min(1.0, min(t * 950, (cue.duration - t) * 150))
            (wave.coerceIn(-1.0, 1.0) * edge * Short.MAX_VALUE).toInt().toShort()
        }
    }

    private fun notes(t: Double, frequencies: DoubleArray, spacing: Double, decay: Double): Double =
        frequencies.indices.sumOf { index ->
            val elapsed = t - index * spacing
            if (elapsed < 0 || elapsed > decay) 0.0 else {
                val phase = TAU * frequencies[index] * elapsed
                val envelope = min(1.0, elapsed * 600) * exp(-5 * elapsed / decay)
                (sin(phase) + 0.22 * sin(phase * 2)) * envelope * 0.37
            }
        }

    private companion object {
        const val SAMPLE_RATE = 24_000
        const val TAU = 2 * PI
        val GEM_NOTES = doubleArrayOf(523.25, 587.33, 659.25, 783.99, 880.0)
        val COIN_NOTES = doubleArrayOf(659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98)
        val ATTRIBUTES: AudioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_GAME)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
    }
}

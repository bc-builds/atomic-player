package app.atomicplayer

import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import java.nio.ByteBuffer
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** Voces claras y modo noche. Los mismos números que en el ordenador: ui/sonido.ts. No sabe nada de Android, para poder probarlo solo */
class Mezcla(private val hz: Int, private val canales: Int, private val modo: String) {
    /** Un filtro de los del Audio EQ Cookbook, con memoria para cada canal */
    private inner class Filtro(b0: Double, b1: Double, b2: Double, a0: Double, a1: Double, a2: Double) {
        private val b = doubleArrayOf(b0 / a0, b1 / a0, b2 / a0)
        private val a = doubleArrayOf(a1 / a0, a2 / a0)
        private val z = Array(canales) { DoubleArray(2) }
        fun pasa(c: Int, x: Double): Double {
            val m = z[c]
            val y = b[0] * x + m[0]
            m[0] = b[1] * x - a[0] * y + m[1]
            m[1] = b[2] * x - a[1] * y
            return y
        }
    }
    private fun graves(f: Double, db: Double): Filtro {
        val g = 10.0.pow(db / 40); val w = 2 * PI * f / hz; val c = cos(w); val r = 2 * sqrt(g) * sin(w) / 2 * sqrt(2.0)
        return Filtro(g * ((g + 1) - (g - 1) * c + r), 2 * g * ((g - 1) - (g + 1) * c), g * ((g + 1) - (g - 1) * c - r), (g + 1) + (g - 1) * c + r, -2 * ((g - 1) + (g + 1) * c), (g + 1) + (g - 1) * c - r)
    }
    private fun pico(f: Double, db: Double, q: Double): Filtro {
        val g = 10.0.pow(db / 40); val w = 2 * PI * f / hz; val r = sin(w) / (2 * q)
        return Filtro(1 + r * g, -2 * cos(w), 1 - r * g, 1 + r / g, -2 * cos(w), 1 - r / g)
    }
    private val voces = modo == "voces"
    private val filtros = when (modo) { "voces" -> listOf(graves(160.0, -5.0), pico(2500.0, 5.0, .8)); "noche" -> listOf(graves(120.0, -6.0)); else -> emptyList() }
    private val tope = if (voces) -24.0 else -36.0
    private val razon = if (voces) 3.0 else 8.0
    private val sube = exp(-1.0 / (hz * if (voces) .005 else .004))
    private val baja = exp(-1.0 / (hz * if (voces) .25 else .35))
    /** Lo que se baja a lo más fuerte, se le devuelve en parte a todo */
    private val extra = 10.0.pow(-tope * (1 - 1 / razon) * .6 / 20)
    private var nivel = 0.0

    /** Un instante: una muestra de cada canal, entre -1 y 1 */
    fun pasa(m: DoubleArray) {
        if (modo.isEmpty()) return
        if (voces) {
            // las voces van en el centro: en estéreo, lo que es igual en los dos lados; con más altavoces, el suyo
            if (canales == 2) { val c = (m[0] + m[1]) / 2; val l = (m[0] - m[1]) / 4; m[0] = c + l; m[1] = c - l }
            else if (canales >= 6) for (i in m.indices) if (i != 2) m[i] *= .5
        }
        var pico = 0.0
        for (i in m.indices) { for (f in filtros) m[i] = f.pasa(i, m[i]); pico = max(pico, abs(m[i])) }
        nivel = if (pico > nivel) pico + (nivel - pico) * sube else pico + (nivel - pico) * baja
        val db = 20 * log10(max(nivel, 1e-6))
        val gana = extra * if (db > tope) 10.0.pow((tope - db) * (1 - 1 / razon) / 20) else 1.0
        for (i in m.indices) m[i] = (m[i] * gana).coerceIn(-1.0, 1.0)
    }
}

/** Mete la mezcla en el camino del sonido de ExoPlayer */
@OptIn(UnstableApi::class)
class Sonido : BaseAudioProcessor() {
    @Volatile var modo = ""
    /** Lo que se le sube o se le baja a esta canción para que suene como las demás. Poco a poco, salvo que aún no suene nada */
    @Volatile private var meta = 1.0
    @Volatile private var ahora = 1.0
    fun ganar(db: Double, ya: Boolean) { meta = 10.0.pow(db / 20); if (ya) ahora = meta }
    private var puesto = ""
    private var mezcla: Mezcla? = null
    private var m = DoubleArray(0)

    override fun onConfigure(f: AudioFormat): AudioFormat = if (f.encoding == C.ENCODING_PCM_16BIT) f else AudioFormat.NOT_SET
    override fun onFlush() { mezcla = null; m = DoubleArray(max(0, inputAudioFormat.channelCount)) }
    override fun queueInput(b: ByteBuffer) {
        if (!b.hasRemaining()) return
        val sale = replaceOutputBuffer(b.remaining())
        val quiere = modo
        if (quiere.isEmpty()) mezcla = null
        if (quiere.isEmpty() && ahora == 1.0 && meta == 1.0) sale.put(b) else {
            if (quiere.isNotEmpty() && (mezcla == null || puesto != quiere)) { mezcla = Mezcla(inputAudioFormat.sampleRate, inputAudioFormat.channelCount, quiere); puesto = quiere; Log.i("AtomicPlayer", "suena con $quiere") }
            while (b.remaining() >= m.size * 2) {
                for (i in m.indices) m[i] = b.short / 32768.0
                mezcla?.pasa(m)
                if (ahora != meta) ahora = if (abs(meta - ahora) < .0005) meta else ahora + (meta - ahora) * .00005
                for (x in m) sale.putShort((x * ahora * 32767).toInt().coerceIn(-32768, 32767).toShort())
            }
        }
        sale.flip()
    }
}

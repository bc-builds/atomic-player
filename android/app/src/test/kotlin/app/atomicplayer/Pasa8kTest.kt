package app.atomicplayer

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin

class Pasa8kTest {
    private fun sale(o: ByteArrayOutputStream) = ShortArray(o.size() / 2).also { ByteBuffer.wrap(o.toByteArray()).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(it) }
    /** Un tono a trozos de 1024, como lo da un descifrador, empezando antes de donde se pide y con el tiempo redondeado al milisegundo, como en los mkv */
    private fun prueba(hz: Int) {
        val o = ByteArrayOutputStream()
        val p = Pasa8k(2.0, 3.0, o)
        var i = 0
        while (!p.harto) { val t = 1.5 + i.toDouble() / hz; p.meter(FloatArray(1024) { (.5 * sin(2 * PI * 1000 * (t + it.toDouble() / hz))).toFloat() }, 1024, hz, (t * 1000).toLong() / 1000.0); i += 1024 }
        p.acabar()
        val x = sale(o)
        assertEquals(24000, x.size)
        // el mismo tono en su segundo exacto, salvo lo poco que retrasa el filtro
        val error = (-6..6).minOf { r -> (100 until 23900).sumOf { k -> abs(x[k] / 32768.0 - .5 * sin(2 * PI * 1000 * (2.0 + (k + r) / 8000.0))) } / 23800 }
        assertTrue("$hz: $error", error < .1)
    }
    @Test fun a48000() = prueba(48000)
    @Test fun a44100() = prueba(44100)
    @Test fun a8000() = prueba(8000)
    @Test fun unHuecoEsSilencio() {
        val o = ByteArrayOutputStream()
        val p = Pasa8k(0.0, 2.0, o)
        val uno = FloatArray(4800) { .5f }
        p.meter(uno, 4800, 48000, 0.0)
        p.meter(uno, 4800, 48000, 1.0)
        p.acabar()
        val x = sale(o)
        assertEquals(8800.0, x.size.toDouble(), 2.0)
        assertTrue(x[400] > 15000); assertEquals(0, x[4000].toInt()); assertTrue(x[8400] > 15000)
    }
}

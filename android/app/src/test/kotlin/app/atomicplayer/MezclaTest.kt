package app.atomicplayer

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sin
import kotlin.math.sqrt

class MezclaTest {
    /** Los decibelios que salen de un tono, con lo de cada lado multiplicado por su número */
    private fun sale(modo: String, hz: Double, izq: Double, der: Double): Double {
        val m = Mezcla(48000, 2, modo)
        var suma = 0.0
        for (i in 0 until 96000) {
            val s = sin(2 * PI * hz * i / 48000)
            val x = doubleArrayOf(s * izq, s * der)
            m.pasa(x)
            assertTrue(max(abs(x[0]), abs(x[1])) <= 1.0)
            if (i >= 48000) suma += x[0] * x[0]
        }
        return 20 * log10(sqrt(suma / 48000))
    }
    @Test fun sinNadaNoToca() { val x = doubleArrayOf(.3, -.7); Mezcla(48000, 2, "").pasa(x); assertEquals(.3, x[0], 0.0); assertEquals(-.7, x[1], 0.0) }
    @Test fun vocesSubeElCentro() {
        assertTrue(sale("voces", 1000.0, .01, .01) - sale("voces", 1000.0, .01, -.01) > 5.5)   // lo de los lados, a la mitad
        assertTrue(sale("voces", 2500.0, .01, .01) - sale("voces", 60.0, .01, .01) > 8)   // y claras, no graves
        assertTrue(sale("voces", 1000.0, .03, .03) > sale("", 1000.0, .03, .03))
    }
    @Test fun nocheIguala() {
        val antes = sale("", 500.0, .9, .9) - sale("", 500.0, .02, .02)
        val ahora = sale("noche", 500.0, .9, .9) - sale("noche", 500.0, .02, .02)
        assertTrue("$antes $ahora", ahora < antes - 20)
        assertTrue(sale("noche", 500.0, .02, .02) > sale("", 500.0, .02, .02) + 10)
        assertTrue(sale("noche", 500.0, .9, .9) < sale("", 500.0, .9, .9))
    }
    @Test fun conSeisAltavoces() {
        val m = Mezcla(48000, 6, "voces")
        val pico = DoubleArray(6)
        for (i in 0 until 48000) { val x = DoubleArray(6) { .01 * sin(2 * PI * 1000 * i / 48000) }; m.pasa(x); if (i > 24000) for (c in x.indices) pico[c] = max(pico[c], abs(x[c])) }
        assertEquals(2.0, pico[2] / pico[0], .05)
    }
}

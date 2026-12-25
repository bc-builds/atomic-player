package app.atomicplayer

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TeleTest {
    @Test fun mensajes() {
        val largo = "ñ".repeat(9000)
        val b = Mensaje("urn:x", "sender-0", "receiver-0", largo).empaquetar()
        assertEquals(b.size - 4, (b[0].toInt() and 255 shl 24) or (b[1].toInt() and 255 shl 16) or (b[2].toInt() and 255 shl 8) or (b[3].toInt() and 255))
        val m = Mensaje.leer(b.copyOfRange(4, b.size))
        assertEquals(listOf("urn:x", "sender-0", "receiver-0", largo), listOf(m.ns, m.de, m.para, m.texto))
        // los mismos bytes que saca logica/tele.ts
        assertArrayEquals("0000001608001201611a0162220163280032077b2261223a317d".chunked(2).map { it.toInt(16).toByte() }.toByteArray(), Mensaje("c", "a", "b", "{\"a\":1}").empaquetar())
    }
    @Test fun trozos() {
        assertEquals(0L..99L, Tele.trozo(null, 100))
        assertEquals(10L..99L, Tele.trozo("bytes=10-", 100))
        assertEquals(10L..19L, Tele.trozo("bytes=10-19", 100))
        assertEquals(10L..99L, Tele.trozo("bytes=10-5000", 100))
        assertEquals(95L..99L, Tele.trozo("bytes=-5", 100))
        assertNull(Tele.trozo("bytes=100-", 100))
    }
    @Test fun cabeceras() = assertEquals(listOf("GET /x HTTP/1.1", "Range: bytes=0-"), Tele.cabecera("GET /x HTTP/1.1\r\nRange: bytes=0-\r\n\r\nresto".byteInputStream()))
    @Test fun aDosCanales() {
        assertArrayEquals(shortArrayOf(16383, 16383, -16383, -16383), floatArrayOf(.5f, -.5f).let { x -> var i = 0; mezclar(2, 1, 1) { x[i++] } })
        val cinco = floatArrayOf(0f, 0f, 1f, 0f, 0f, 0f)   // solo el del centro: las voces, a los dos lados
        val r = cinco.let { x -> var i = 0; mezclar(1, 6, 1) { x[i++] } }
        assertEquals(r[0], r[1]); assertEquals(13900.0, r[0].toDouble(), 100.0)
        assertEquals(4, mezclar(4, 2, 2) { .1f }.size)
    }
}

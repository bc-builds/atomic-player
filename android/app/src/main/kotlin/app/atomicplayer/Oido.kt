package app.atomicplayer

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.TrackOutput
import io.github.anilbeesetti.nextlib.media3ext.ffdecoder.Descifra
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.concurrent.thread
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp

/** De lo que sea a un canal de 8000 muestras por segundo, puesto en su segundo exacto: si falta un trozo, silencio. No sabe nada de Android, para poder probarlo solo */
class Pasa8k(private val desde: Double, dura: Double, private val sale: OutputStream) {
    private val tope = (dura * 8000).toLong()
    private var van = 0L   // las que ya han salido
    private var toca = Double.NEGATIVE_INFINITY   // en qué segundo debería empezar el siguiente trozo
    private var suma = 0.0
    private var n = 0
    private var a = 0.0
    private var b = 0.0
    private val lleno = ByteArray(8192)
    private var hay = 0
    val harto get() = van >= tope
    private fun soltar(x: Double) {
        if (harto) return
        val v = (x * 32767).toInt().coerceIn(-32768, 32767)
        lleno[hay++] = v.toByte(); lleno[hay++] = (v shr 8).toByte()
        van++
        if (hay == lleno.size) acabar()
    }
    fun acabar() { sale.write(lleno, 0, hay); hay = 0 }
    /** Un trozo con todos los canales mezclados. «t» es el segundo del vídeo en que empieza */
    fun meter(x: FloatArray, cuantas: Int, hz: Int, t: Double) {
        // los mkv redondean el tiempo al milisegundo: si va seguido manda la cuenta de aquí, que recolocar cada trozo mete saltos
        if (abs(t - toca) > .04) toca = t
        val donde = (toca - desde) * 8000
        toca += cuantas.toDouble() / hz
        if (donde - van > 400) { while (van < donde && !harto) soltar(0.0); suma = 0.0; n = 0 }
        val k = 1 - exp(-2 * PI * 3400 / hz)
        for (i in 0 until cuantas) {
            a += (x[i] - a) * k; b += (a - b) * k   // fuera lo que no cabe en 8000
            suma += b; n++
            val aqui = donde + (i + 1) * 8000.0 / hz
            if (aqui < van + 1) { if (aqui < 1 && van == 0L) { suma = 0.0; n = 0 }; continue }
            soltar(suma / n)
            while (aqui >= van + 1 && aqui - van < 400 && !harto) soltar(b)   // si venía a menos de 8000, se repite
            suma = 0.0; n = 0
        }
    }
}

/** El sonido de un trozo de un archivo sin reproducirlo, para compararlo: logica/oido.ts. En el ordenador lo hace ffmpeg */
@OptIn(UnstableApi::class)
class Oido(private val ctx: Context, private val uri: Uri) {
    private class Harto : IOException()

    fun abrir(desde: Double, dura: Double, cual: Int): InputStream {
        val (lee, escribe) = ParcelFileDescriptor.createPipe()
        thread(name = "oido", priority = Thread.MIN_PRIORITY) {
            val antes = System.nanoTime()
            try {
                ParcelFileDescriptor.AutoCloseOutputStream(escribe).use { s ->
                    val pasa = Pasa8k(desde, dura, s)
                    var van = 0
                    var pista: Pista? = null
                    try {
                        recorrer(ctx, uri, { true }, "No puedo escuchar este archivo.", (desde * 1e6).toLong(), { if (pista == null) throw Harto() }) { _, tipo -> if (tipo == C.TRACK_TYPE_AUDIO && van++ == cual) Pista(pasa, desde + dura).also { pista = it } else Tira() }
                        pista?.cerrar()
                    } catch (e: Harto) { /* ya está todo */ } finally { pista?.soltar() }
                    pasa.acabar()
                }
                Log.i("AtomicPlayer", "oídos ${dura.toInt()} s en ${(System.nanoTime() - antes) / 1_000_000} ms")
            } catch (e: Exception) { Log.i("AtomicPlayer", "oído: $e") }   // también cuando la interfaz deja de escuchar
        }
        return ParcelFileDescriptor.AutoCloseInputStream(lee)
    }

    private class Pista(private val pasa: Pasa8k, private val hasta: Double) : TrackOutput {
        private var datos = ByteArray(16384)
        private var n = 0
        private var f: Format? = null
        private var descifra: Descifra? = null
        private var mezcla = FloatArray(8192)
        private fun cabe(mas: Int) { if (n + mas > datos.size) datos = datos.copyOf(maxOf(datos.size * 2, n + mas)) }
        override fun format(x: Format) { if (f != null) return; f = x; if (x.sampleMimeType != MimeTypes.AUDIO_RAW) descifra = Descifra(x, ::suena) }
        override fun sampleData(e: DataReader, cuanto: Int, puedeAcabar: Boolean, parte: Int): Int {
            cabe(cuanto)
            val r = e.read(datos, n, cuanto)
            if (r == C.RESULT_END_OF_INPUT) { if (puedeAcabar) return r; throw EOFException() }
            n += r
            return r
        }
        override fun sampleData(d: ParsableByteArray, cuanto: Int, parte: Int) { cabe(cuanto); d.readBytes(datos, n, cuanto); n += cuanto }
        override fun sampleMetadata(t: Long, marcas: Int, tamano: Int, detras: Int, c: TrackOutput.CryptoData?) {
            if (pasa.harto || t / 1e6 > hasta + 1) { cerrar(); throw Harto() }
            val de = n - detras - tamano
            val d = descifra
            if (d != null) d.meter(datos, de, tamano, t) else crudo(ByteBuffer.wrap(datos, de, tamano).order(ByteOrder.LITTLE_ENDIAN), t)
            datos.copyInto(datos, 0, n - detras, n)
            n = detras
        }
        /** Un wav ya viene descifrado, pero cada uno a su manera */
        private fun crudo(b: ByteBuffer, t: Long) {
            val x = f!!
            val (bytes, lee) = when (x.pcmEncoding) {
                C.ENCODING_PCM_16BIT -> 2 to { b.short / 32768f }
                C.ENCODING_PCM_24BIT -> 3 to { ((b.get().toInt() and 255) or (b.get().toInt() and 255 shl 8) or (b.get().toInt() shl 16)) / 8388608f }
                C.ENCODING_PCM_32BIT -> 4 to { b.int / 2147483648f }
                C.ENCODING_PCM_FLOAT -> 4 to { b.float }
                C.ENCODING_PCM_8BIT -> 1 to { ((b.get().toInt() and 255) - 128) / 128f }
                else -> throw Aviso("No puedo escuchar este archivo.")
            }
            juntar(b.remaining() / bytes / x.channelCount, x.channelCount, x.sampleRate, t, lee)
        }
        private fun suena(b: ByteBuffer, canales: Int, hz: Int, t: Long) = juntar(b.remaining() / 2 / canales, canales, hz, t) { b.short / 32768f }
        private inline fun juntar(cuantas: Int, canales: Int, hz: Int, t: Long, lee: () -> Float) {
            if (mezcla.size < cuantas) mezcla = FloatArray(cuantas)
            for (i in 0 until cuantas) { var s = 0f; repeat(canales) { s += lee() }; mezcla[i] = s / canales }
            pasa.meter(mezcla, cuantas, hz, t / 1e6)
        }
        fun cerrar() { descifra?.cerrar() }
        fun soltar() { descifra?.soltar() }
    }
}

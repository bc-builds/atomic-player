package app.atomicplayer

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.text.CueDecoder
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException

/** Todas las frases de unos subtítulos de dentro, en srt. Hay que recorrer el vídeo entero: el reproductor solo las da según llegan */
@OptIn(UnstableApi::class)
class Letras(private val ctx: Context, private val sigue: () -> Boolean) {
    private class Trozo(val de: Long, val a: Long, val texto: String)

    /** Guarda las frases de una pista */
    private class Junta : TrackOutput {
        val salen = ArrayList<Trozo>()
        private val lee = CueDecoder()
        private var datos = ByteArray(4096)
        private var n = 0
        private fun cabe(mas: Int) { if (n + mas > datos.size) datos = datos.copyOf(maxOf(datos.size * 2, n + mas)) }
        override fun format(f: Format) = Unit
        override fun sampleData(e: DataReader, cuanto: Int, puedeAcabar: Boolean, parte: Int): Int {
            cabe(cuanto)
            val r = e.read(datos, n, cuanto)
            if (r == C.RESULT_END_OF_INPUT) { if (puedeAcabar) return r; throw EOFException() }
            n += r
            return r
        }
        override fun sampleData(d: ParsableByteArray, cuanto: Int, parte: Int) { cabe(cuanto); d.readBytes(datos, n, cuanto); n += cuanto }
        override fun sampleMetadata(t: Long, marcas: Int, tamano: Int, detras: Int, c: TrackOutput.CryptoData?) {
            val de = n - detras - tamano
            val x = lee.decode(t, datos, de, tamano)
            datos.copyInto(datos, 0, n - detras, n)
            n = detras
            val texto = x.cues.mapNotNull { it.text?.toString()?.trim() }.filter { it.isNotEmpty() }.joinToString("\n")
            salen += Trozo(t, if (x.durationUs == C.TIME_UNSET) C.TIME_UNSET else t + x.durationUs, texto)
        }
    }
    private class Tira : TrackOutput {
        private val nada = ByteArray(65536)
        override fun format(f: Format) = Unit
        override fun sampleData(e: DataReader, cuanto: Int, puedeAcabar: Boolean, parte: Int): Int {
            val r = e.read(nada, 0, minOf(cuanto, nada.size))
            if (r == C.RESULT_END_OF_INPUT && !puedeAcabar) throw EOFException()
            return r
        }
        override fun sampleData(d: ParsableByteArray, cuanto: Int, parte: Int) = d.skipBytes(cuanto)
        override fun sampleMetadata(t: Long, marcas: Int, tamano: Int, detras: Int, c: TrackOutput.CryptoData?) = Unit
    }

    fun srt(uri: Uri, cual: Int): String {
        val f = ctx.contentResolver.openFileDescriptor(uri, "r") ?: throw Aviso("El vídeo ya no está donde estaba.")
        return ParcelFileDescriptor.AutoCloseInputStream(f).use { e ->
            val canal = e.channel
            val largo = canal.size()
            // de medio mega en medio mega: el que abre los vídeos pide de byte en byte, y cada viaje al disco cuesta
            val tengo = ByteArray(512 * 1024)
            var va = 0
            var hay = 0
            val lector = DataReader { b, de, n ->
                if (va >= hay) { hay = e.read(tengo); va = 0 }
                if (hay <= 0) C.RESULT_END_OF_INPUT else minOf(n, hay - va).also { tengo.copyInto(b, de, va, va + it); va += it }
            }
            var entra = DefaultExtractorInput(lector, 0, largo)
            val abre = DefaultExtractorsFactory().createExtractors(uri, emptyMap()).firstOrNull { try { it.sniff(entra) } catch (x: EOFException) { false } finally { entra.resetPeekPosition() } } ?: throw Aviso(NO)
            val junta = Junta()
            var van = 0
            val pistas = HashMap<Int, TrackOutput>()
            abre.init(object : ExtractorOutput {
                override fun track(id: Int, tipo: Int) = pistas.getOrPut(id) { if (tipo == C.TRACK_TYPE_TEXT && van++ == cual) junta else Tira() }
                override fun endTracks() = Unit
                override fun seekMap(m: SeekMap) = Unit
            })
            val sitio = PositionHolder()
            try {
                while (true) {
                    if (!sigue()) throw InterruptedIOException()
                    when (abre.read(entra, sitio)) {
                        Extractor.RESULT_END_OF_INPUT -> break
                        Extractor.RESULT_SEEK -> { canal.position(sitio.position); va = 0; hay = 0; entra = DefaultExtractorInput(lector, sitio.position, largo) }
                    }
                }
            } catch (x: IOException) {
                if (x is InterruptedIOException || junta.salen.isEmpty()) throw Aviso(NO)   // uno a medio bajar: valen las que ya hay
            } finally { abre.release() }
            val l = junta.salen.sortedBy { it.de }
            val sale = StringBuilder()
            l.forEachIndexed { i, t ->
                val a = if (t.a != C.TIME_UNSET) t.a else l.drop(i + 1).firstOrNull { it.de > t.de }?.de ?: (t.de + 4_000_000)
                if (t.texto.isNotEmpty()) sale.append("${i + 1}\n${hora(t.de)} --> ${hora(a)}\n${t.texto.replace(Regex("\n\\s*\n+"), "\n")}\n\n")
            }
            sale.toString()
        }
    }
    private fun hora(us: Long): String { val ms = us / 1000; return "%02d:%02d:%02d,%03d".format(java.util.Locale.ROOT, ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000) }
    private companion object { const val NO = "No puedo leer esas frases." }
}

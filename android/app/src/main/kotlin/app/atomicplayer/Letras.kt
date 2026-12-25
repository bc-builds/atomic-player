package app.atomicplayer

import android.content.Context
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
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
    fun srt(uri: Uri, cual: Int): String {
        val junta = Junta()
        var van = 0
        try {
            recorrer(ctx, uri, sigue, NO) { _, tipo -> if (tipo == C.TRACK_TYPE_TEXT && van++ == cual) junta else Tira() }
        } catch (x: IOException) {
            if (x is InterruptedIOException || junta.salen.isEmpty()) throw Aviso(NO)   // uno a medio bajar: valen las que ya hay
        }
        val l = junta.salen.sortedBy { it.de }
        val sale = StringBuilder()
        l.forEachIndexed { i, t ->
            val a = if (t.a != C.TIME_UNSET) t.a else l.drop(i + 1).firstOrNull { it.de > t.de }?.de ?: (t.de + 4_000_000)
            if (t.texto.isNotEmpty()) sale.append("${i + 1}\n${hora(t.de)} --> ${hora(a)}\n${t.texto.replace(Regex("\n\\s*\n+"), "\n")}\n\n")
        }
        return sale.toString()
    }
    private fun hora(us: Long): String { val ms = us / 1000; return "%02d:%02d:%02d,%03d".format(java.util.Locale.ROOT, ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000) }
    private companion object { const val NO = "No puedo leer esas frases." }
}

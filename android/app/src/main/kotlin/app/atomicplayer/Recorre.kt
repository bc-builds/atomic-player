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
import java.io.EOFException
import java.io.InterruptedIOException

/** Una pista que no interesa */
@OptIn(UnstableApi::class)
class Tira : TrackOutput {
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

/** Pasa por un vídeo sin reproducirlo y reparte lo de cada pista a quien diga «pista». «desde», en microsegundos */
@OptIn(UnstableApi::class)
fun recorrer(ctx: Context, uri: Uri, sigue: () -> Boolean, falla: String, desde: Long = 0, sabidas: () -> Unit = {}, saltado: () -> Unit = {}, pista: (Int, Int) -> TrackOutput) {
    val f = ctx.contentResolver.openFileDescriptor(uri, "r") ?: throw Aviso("El vídeo ya no está donde estaba.")
    ParcelFileDescriptor.AutoCloseInputStream(f).use { e ->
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
        fun entrar(sitio: Long): DefaultExtractorInput { canal.position(sitio); va = 0; hay = 0; return DefaultExtractorInput(lector, sitio, largo) }
        var entra = entrar(0)
        val abre = DefaultExtractorsFactory().createExtractors(uri, emptyMap()).firstOrNull { try { it.sniff(entra) } catch (x: EOFException) { false } finally { entra.resetPeekPosition() } } ?: throw Aviso(falla)
        val pistas = HashMap<Int, TrackOutput>()
        var mapa: SeekMap? = null
        var todas = false
        abre.init(object : ExtractorOutput {
            override fun track(id: Int, tipo: Int) = pistas.getOrPut(id) { pista(id, tipo) }
            override fun endTracks() { todas = true; sabidas() }
            override fun seekMap(m: SeekMap) { mapa = m }
        })
        val sitio = PositionHolder()
        var falta = desde > 0
        try {
            while (true) {
                if (!sigue()) throw InterruptedIOException()
                when (abre.read(entra, sitio)) {
                    Extractor.RESULT_END_OF_INPUT -> break
                    Extractor.RESULT_SEEK -> entra = entrar(sitio.position)
                }
                if (falta && todas) mapa?.let { m ->
                    falta = false
                    if (m.isSeekable) { val p = m.getSeekPoints(desde).first; abre.seek(p.position, desde); entra = entrar(p.position) }
                    saltado()
                }
            }
        } finally { abre.release() }
    }
}

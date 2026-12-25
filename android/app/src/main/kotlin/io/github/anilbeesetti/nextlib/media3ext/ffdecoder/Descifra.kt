// En el paquete de la librería: su descifrador solo se deja usar desde dentro
package io.github.anilbeesetti.nextlib.media3ext.ffdecoder

import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.util.UnstableApi
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** El ffmpeg de la app, a toda velocidad y sin reproductor. «suena» recibe 16 bits, los canales, las muestras por segundo y los microsegundos */
@OptIn(UnstableApi::class)
class Descifra(f: Format, private val suena: (ByteBuffer, Int, Int, Long) -> Unit) {
    private val d = try {
        if (!FfmpegLibrary.supportsFormat(f.sampleMimeType!!)) throw IOException("sin descifrador para ${f.sampleMimeType}")
        FfmpegAudioDecoder(f, 16, 16, maxOf(f.maxInputSize, 6144), false)
    } catch (e: FfmpegDecoderException) { throw IOException(e) }

    /** true si ya ha salido el último */
    private fun sacar(): Boolean {
        while (true) {
            val o = d.dequeueOutputBuffer() ?: return false
            try {
                if (o.isEndOfStream) return true
                val b = o.data
                if (b != null && b.hasRemaining() && !o.shouldBeSkipped) suena(b.order(ByteOrder.nativeOrder()), d.channelCount, d.sampleRate, o.timeUs)
            } finally { o.release() }
        }
    }
    private fun hueco() = run {
        var i = d.dequeueInputBuffer()
        while (i == null) { sacar(); i = d.dequeueInputBuffer() ?: run { Thread.sleep(0, 200_000); null } }
        i
    }
    fun meter(x: ByteArray, de: Int, n: Int, t: Long) = try {
        val i = hueco()
        i.ensureSpaceForWrite(n)
        i.data!!.put(x, de, n)
        i.flip()
        i.timeUs = t
        d.queueInputBuffer(i)
        sacar()
    } catch (e: FfmpegDecoderException) { throw IOException(e) }
    fun cerrar() {
        try {
            val i = hueco()
            i.addFlag(C.BUFFER_FLAG_END_OF_STREAM)
            d.queueInputBuffer(i)
            while (!sacar()) Thread.sleep(0, 200_000)
        } catch (e: FfmpegDecoderException) { throw IOException(e) }
    }
    fun soltar() = d.release()
}

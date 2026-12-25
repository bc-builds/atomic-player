package app.atomicplayer

import android.content.Context
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.net.Uri
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.MediaFormatUtil
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.TrackOutput
import androidx.media3.muxer.BufferInfo
import androidx.media3.muxer.FragmentedMp4Muxer
import io.github.anilbeesetti.nextlib.media3ext.ffdecoder.Descifra
import org.json.JSONArray
import org.json.JSONObject
import java.io.EOFException
import java.io.IOException
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.channels.Channels

/** Junta los trozos de una pista y los da enteros */
@OptIn(UnstableApi::class)
abstract class Entera : TrackOutput {
    private var datos = ByteArray(65536)
    private var n = 0
    var f: Format? = null; private set
    override fun format(x: Format) { if (f == null) { f = x; sabe(x) } }
    open fun sabe(x: Format) = Unit
    abstract fun muestra(b: ByteArray, de: Int, cuanto: Int, t: Long, clave: Boolean)
    private fun cabe(mas: Int) { if (n + mas > datos.size) datos = datos.copyOf(maxOf(datos.size * 2, n + mas)) }
    override fun sampleData(e: DataReader, cuanto: Int, puedeAcabar: Boolean, parte: Int): Int {
        cabe(cuanto)
        val r = e.read(datos, n, cuanto)
        if (r == C.RESULT_END_OF_INPUT) { if (puedeAcabar) return r; throw EOFException() }
        n += r
        return r
    }
    override fun sampleData(d: ParsableByteArray, cuanto: Int, parte: Int) { cabe(cuanto); d.readBytes(datos, n, cuanto); n += cuanto }
    override fun sampleMetadata(t: Long, marcas: Int, tamano: Int, detras: Int, c: TrackOutput.CryptoData?) {
        muestra(datos, n - detras - tamano, tamano, t, marcas and C.BUFFER_FLAG_KEY_FRAME != 0)
        datos.copyInto(datos, 0, n - detras, n)
        n = detras
    }
}

/** Le cambia la caja a un vídeo para que se lo trague la tele: la imagen se copia tal cual y el sonido, si hace falta, pasa a AAC. En el ordenador lo hace ffmpeg */
@OptIn(UnstableApi::class)
class Envasa(private val ctx: Context, private val uri: Uri) {
    private class Basta : IOException()
    /** Lo que lleva dentro, y desde qué microsegundo se puede empezar si se quiere ir al «t» */
    class Dentro(val video: Format?, val audios: List<Format>, val subs: List<Format>, val clave: Long)
    fun mirar(t: Long): Dentro {
        class Una(val tipo: Int) { var f: Format? = null }
        val hay = ArrayList<Una>()
        var clave = -1L
        var saltado = t <= 0
        var pasan = 0
        fun conVideo() = hay.any { it.tipo == C.TRACK_TYPE_VIDEO }
        // en algunos archivos no se sabe cómo es una pista hasta que sale algo de ella
        fun sabido() = ++pasan > 300 || hay.all { it.f != null || it.tipo == C.TRACK_TYPE_TEXT }
        try {
            recorrer(ctx, uri, { true }, "No puedo abrir este archivo.", t, saltado = { saltado = true }) { _, tipo ->
                if (tipo != C.TRACK_TYPE_VIDEO && tipo != C.TRACK_TYPE_AUDIO && tipo != C.TRACK_TYPE_TEXT) return@recorrer Tira()
                val yo = Una(tipo)
                val primero = tipo == C.TRACK_TYPE_VIDEO && !conVideo()
                hay += yo
                object : Entera() {
                    override fun sabe(x: Format) { yo.f = x }
                    override fun muestra(b: ByteArray, de: Int, cuanto: Int, ts: Long, clave0: Boolean) {
                        // sin imagen no hay que buscar ningún sitio: con saber qué suena basta
                        if (!conVideo()) { if (tipo == C.TRACK_TYPE_AUDIO && sabido()) throw Basta(); return }
                        if (!primero || !saltado) return
                        if (clave0 && (ts <= t || clave < 0)) clave = ts
                        if (ts >= t && clave >= 0 && sabido()) throw Basta()
                    }
                }
            }
        } catch (e: Basta) { /* ya se sabe todo */ }
        fun de(tipo: Int) = hay.filter { it.tipo == tipo }.mapNotNull { it.f }
        return Dentro(de(C.TRACK_TYPE_VIDEO).firstOrNull(), de(C.TRACK_TYPE_AUDIO), de(C.TRACK_TYPE_TEXT), if (conVideo()) maxOf(0, clave) else t)
    }

    /** Un mp4 a trozos que empieza en cero. «desde», uno de los que da mirar(). Escribe al paso al que lee la tele */
    fun meter(desde: Long, cual: Int, conVideo: Boolean, sale: OutputStream) {
        val caja = FragmentedMp4Muxer.Builder(Channels.newChannel(sale)).setFragmentDurationMs(1000).build()
        val esperan = ArrayList<() -> Unit>()   // hasta saber cómo es cada pista no se puede empezar
        var pesan = 0
        var imagen = if (conVideo) -1 else -2
        var suena = -1
        var hayAudio = false
        var listos = false
        fun empezar() {
            if (listos || imagen == -1 || (hayAudio && suena < 0)) return
            listos = true
            esperan.forEach { it() }
            esperan.clear()
        }
        fun dar(pista: () -> Int, b: ByteArray, t: Long, clave: Boolean) {
            val hace = { caja.writeSampleData(pista(), ByteBuffer.wrap(b), BufferInfo(t, b.size, if (clave) C.BUFFER_FLAG_KEY_FRAME else 0)) }
            if (listos) return hace()
            esperan += hace
            pesan += b.size
            if (pesan > 48_000_000) throw IOException("no aparece el sonido")
        }
        var aac: Aac? = null
        var descifra: Descifra? = null
        var van = 0
        try {
            recorrer(ctx, uri, { true }, "No puedo abrir este archivo.", desde, sabidas = { if (!hayAudio) empezar() }) { _, tipo ->
                if (tipo == C.TRACK_TYPE_VIDEO && imagen == -1) object : Entera() {
                    var empezado = false
                    override fun sabe(x: Format) { imagen = caja.addTrack(x); empezar() }
                    override fun muestra(b: ByteArray, de: Int, cuanto: Int, t: Long, clave: Boolean) {
                        if (!empezado) { if (!clave || t < desde) return; empezado = true }
                        if (t >= desde) dar({ imagen }, b.copyOfRange(de, de + cuanto), t - desde, clave)
                    }
                } else if (tipo == C.TRACK_TYPE_AUDIO && van++ == cual) object : Entera() {
                    override fun sabe(x: Format) {
                        if (x.sampleMimeType == MimeTypes.AUDIO_AAC && x.channelCount <= 2 && x.initializationData.isNotEmpty()) { suena = caja.addTrack(x); return empezar() }
                        val a = Aac({ suena = caja.addTrack(it); empezar() }) { b, t -> dar({ suena }, b, t, true) }
                        aac = a
                        if (x.sampleMimeType != MimeTypes.AUDIO_RAW) descifra = Descifra(x) { b, canales, hz, t -> a.meter(b, b.remaining() / 2 / canales, canales, hz, t - desde) { b.short / 32768f } }
                    }
                    override fun muestra(b: ByteArray, de: Int, cuanto: Int, t: Long, clave: Boolean) {
                        val a = aac
                        if (a == null) { if (t >= desde) dar({ suena }, b.copyOfRange(de, de + cuanto), t - desde, true); return }
                        val d = descifra
                        if (d != null) { if (t >= desde - 200_000) d.meter(b, de, cuanto, t); return }
                        if (t < desde) return
                        val e = ByteBuffer.wrap(b, de, cuanto).order(ByteOrder.LITTLE_ENDIAN)
                        val (bytes, lee) = lector(e, f!!.pcmEncoding)
                        a.meter(e, cuanto / bytes / f!!.channelCount, f!!.channelCount, f!!.sampleRate, t - desde, lee)
                    }
                }.also { hayAudio = true } else Tira()
            }
            descifra?.cerrar()
            aac?.acabar()
            caja.close()
        } finally { aac?.soltar(); descifra?.soltar() }
    }

    companion object {
        /** Lo que la tele se traga tal cual, con el nombre con el que hay que dárselo. Vacío si hay que envasarlo */
        fun tal(caja: String, d: Dentro): String {
            val s = d.audios.firstOrNull()
            val dos = s == null || s.channelCount <= 2
            fun suena(vararg l: String) = s == null || (dos && s.sampleMimeType in l)
            if (d.video == null) return if (s == null || !dos) "" else when (s.sampleMimeType) {
                MimeTypes.AUDIO_MPEG -> if ("mpeg" in caja || "mp3" in caja) "audio/mpeg" else ""
                MimeTypes.AUDIO_AAC -> if ("mp4" in caja || "m4a" in caja) "audio/mp4" else ""
                MimeTypes.AUDIO_FLAC -> if ("flac" in caja) "audio/flac" else ""
                MimeTypes.AUDIO_OPUS, MimeTypes.AUDIO_VORBIS -> if ("ogg" in caja || "opus" in caja) "audio/ogg" else ""
                MimeTypes.AUDIO_RAW -> if ("wav" in caja && s.pcmEncoding == C.ENCODING_PCM_16BIT) "audio/wav" else ""
                else -> ""
            }
            return when (d.video.sampleMimeType) {
                MimeTypes.VIDEO_H264 -> if ("mp4" in caja && suena(MimeTypes.AUDIO_AAC, MimeTypes.AUDIO_MPEG)) "video/mp4" else ""
                MimeTypes.VIDEO_VP8, MimeTypes.VIDEO_VP9 -> if ("webm" in caja && suena(MimeTypes.AUDIO_OPUS, MimeTypes.AUDIO_VORBIS)) "video/webm" else ""
                else -> ""
            }
        }
        /** Un wav ya viene descifrado, pero cada uno a su manera */
        fun lector(b: ByteBuffer, como: Int): Pair<Int, () -> Float> = when (como) {
            C.ENCODING_PCM_16BIT -> 2 to { b.short / 32768f }
            C.ENCODING_PCM_24BIT -> 3 to { ((b.get().toInt() and 255) or (b.get().toInt() and 255 shl 8) or (b.get().toInt() shl 16)) / 8388608f }
            C.ENCODING_PCM_32BIT -> 4 to { b.int / 2147483648f }
            C.ENCODING_PCM_FLOAT -> 4 to { b.float }
            C.ENCODING_PCM_8BIT -> 1 to { ((b.get().toInt() and 255) - 128) / 128f }
            else -> throw Aviso("No puedo escuchar este archivo.")
        }
        private fun ficha(n: Int, f: Format) = JSONObject().put("n", n).put("idioma", f.language ?: "").put("titulo", f.label ?: "").put("codec", f.codecs ?: f.sampleMimeType ?: "")
        fun pistas(d: Dentro): JSONObject {
            val dibujos = Regex("pgs|vobsub|dvbsub", RegexOption.IGNORE_CASE)
            return JSONObject().put("audios", JSONArray(d.audios.mapIndexed(::ficha)))
                .put("subs", JSONArray(d.subs.mapIndexed { n, f -> n to f }.filter { (_, f) -> !dibujos.containsMatchIn("${f.sampleMimeType} ${f.codecs}") }.map { (n, f) -> ficha(n, f) }))
        }
    }
}

/** De sonido en crudo a AAC de dos canales, con el codificador del móvil */
@OptIn(UnstableApi::class)
private class Aac(private val alSaber: (Format) -> Unit, private val da: (ByteArray, Long) -> Unit) {
    private var c: MediaCodec? = null
    private val info = MediaCodec.BufferInfo()
    private var hz = 0
    private var cada = 1   // un disco a 96000 no cabe en AAC: se juntan de dos en dos
    private var toca = Long.MIN_VALUE

    private fun empezar(suyos: Int) {
        while (suyos / cada > 48000) cada++
        hz = suyos / cada
        val f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, hz, 2).apply {
            setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            setInteger(MediaFormat.KEY_BIT_RATE, 192_000)
            setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
        }
        c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC).apply { configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE); start() }
    }
    /** «t», en microsegundos. Lo de antes de cero se tira */
    fun meter(b: ByteBuffer, cuantas: Int, canales: Int, suyos: Int, t: Long, lee: () -> Float) {
        if (c == null) empezar(suyos)
        val x = mezclar(cuantas, canales, cada, lee)
        var i = 0
        // los mkv redondean al milisegundo: si va seguido, manda la cuenta de aquí
        if (toca == Long.MIN_VALUE || kotlin.math.abs(t - toca) > 40_000) toca = t
        val sobran = if (toca < 0) minOf(x.size / 2L, (-toca * hz + 999_999) / 1_000_000).toInt() else 0
        i += sobran * 2
        toca += sobran * 1_000_000L / hz
        while (i < x.size) {
            val c = c!!
            val h = c.dequeueInputBuffer(5000)
            if (h < 0) { sacar(0); continue }
            val s = c.getInputBuffer(h)!!.order(ByteOrder.nativeOrder())
            val n = minOf(x.size - i, s.remaining() / 4 * 2)
            for (k in i until i + n) s.putShort(x[k])
            c.queueInputBuffer(h, 0, n * 2, toca, 0)
            toca += n / 2 * 1_000_000L / hz
            i += n
            sacar(0)
        }
    }
    private fun sacar(espera: Long): Boolean {
        val c = c!!
        while (true) {
            val h = c.dequeueOutputBuffer(info, espera)
            if (h == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { alSaber(MediaFormatUtil.createFormatFromMediaFormat(c.outputFormat)); continue }
            if (h < 0) return false
            if (info.size > 0 && info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                val b = ByteArray(info.size)
                c.getOutputBuffer(h)!!.apply { position(info.offset) }.get(b)
                da(b, maxOf(0, info.presentationTimeUs))
            }
            c.releaseOutputBuffer(h, false)
            if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return true
        }
    }
    fun acabar() {
        val c = c ?: return
        var h = c.dequeueInputBuffer(5000)
        while (h < 0) { sacar(0); h = c.dequeueInputBuffer(5000) }
        c.queueInputBuffer(h, 0, 0, maxOf(0, toca), MediaCodec.BUFFER_FLAG_END_OF_STREAM)
        for (i in 0 until 200) if (sacar(10_000)) return
        Log.w("AtomicPlayer", "el codificador no acaba")
    }
    fun soltar() { try { c?.stop() } catch (e: IllegalStateException) { Log.w("AtomicPlayer", e) }; c?.release(); c = null }
}
/** A dos canales. En 5.1 las voces van en el del centro: que se oigan bien */
fun mezclar(cuantas: Int, canales: Int, cada: Int, lee: () -> Float): ShortArray {
    val x = ShortArray(cuantas / cada * 2)
    val m = FloatArray(canales)
    var iz = 0f
    var de = 0f
    for (i in 0 until cuantas) {
        for (k in 0 until canales) m[k] = lee()
        when {
            canales == 1 -> { iz += m[0]; de += m[0] }
            canales < 5 -> { iz += m[0]; de += m[1] }
            else -> { val c = m[2] * .707f; val atras = if (canales > 5) 4 else 3; iz += (m[0] + c + m[atras] * .5f) * .6f; de += (m[1] + c + m[atras + 1] * .5f) * .6f }
        }
        if (i % cada == cada - 1 && i / cada * 2 + 1 < x.size) {
            x[i / cada * 2] = (iz / cada * 32767).toInt().coerceIn(-32768, 32767).toShort()
            x[i / cada * 2 + 1] = (de / cada * 32767).toInt().coerceIn(-32768, 32767).toShort()
            iz = 0f; de = 0f
        }
    }
    return x
}

package app.atomicplayer

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Size
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap

/** Lo que se le puede contar tal cual a quien usa la app */
class Aviso(texto: String) : Exception(texto)

/** Los vídeos del móvil. La interfaz solo maneja sus números */
class Videos(private val ctx: Context) {
    private val cr = ctx.contentResolver
    private val uris = ConcurrentHashMap<String, Uri>()

    fun uri(id: String) = uris[id] ?: throw Aviso("Ese vídeo ya no está.")

    val permisos: Array<String>
        get() = when {
            Build.VERSION.SDK_INT >= 34 -> arrayOf(Manifest.permission.READ_MEDIA_VIDEO, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
            Build.VERSION.SDK_INT >= 33 -> arrayOf(Manifest.permission.READ_MEDIA_VIDEO)
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
    fun permiso() = permisos.any { ctx.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

    private fun origen(ruta: String) = when {
        ruta.startsWith("Download/Atomic Download") -> "download"
        ruta.startsWith("Download/Atomic Convert") -> "convert"
        ruta.startsWith("Movies/Atomic Send") -> "send"
        ruta.startsWith("Download/") -> "descargas"
        else -> "videos"
    }

    fun todos(): JSONArray {
        val salen = JSONArray()
        if (!permiso()) return salen
        val c = MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        val campos = arrayOf("_id", "_display_name", "_size", "date_modified", "relative_path", "duration")
        cr.query(c, campos, "_size > 0", null, "date_modified DESC")?.use {
            while (it.moveToNext()) {
                val id = "m" + it.getLong(0)
                val ruta = it.getString(4).orEmpty()
                uris[id] = ContentUris.withAppendedId(c, it.getLong(0))
                salen.put(JSONObject().put("id", id).put("nombre", it.getString(1) ?: continue).put("bytes", it.getLong(2)).put("fecha", it.getLong(3) * 1000)
                    .put("carpeta", ruta.trimEnd('/').substringAfterLast('/')).put("origen", origen(ruta)).put("dur", it.getLong(5) / 1000.0))
            }
        }
        return salen
    }

    /** Uno que llega de fuera. Si es de la galería lleva el mismo número que en la biblioteca */
    fun registrar(uri: Uri): JSONObject {
        val deMedia = uri.lastPathSegment?.takeIf { uri.authority == MediaStore.AUTHORITY && it.all(Char::isDigit) }
        val id = if (deMedia != null) "m$deMedia" else "x" + Integer.toHexString(uri.toString().hashCode())
        var nombre = uri.lastPathSegment?.substringAfterLast('/') ?: "vídeo"
        var bytes = 0L
        if (uri.scheme == "content") cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
            if (it.moveToFirst()) { nombre = it.getString(0) ?: nombre; bytes = it.getLong(1) }
        }
        uris[id] = uri
        return JSONObject().put("id", id).put("nombre", nombre).put("bytes", bytes).put("fecha", System.currentTimeMillis()).put("carpeta", "").put("origen", "videos")
    }

    fun foto(id: String): ByteArray {
        val u = uri(id)
        val b = if (id[0] == 'm') cr.loadThumbnail(u, Size(480, 480), null) else MediaMetadataRetriever().run {
            try { setDataSource(ctx, u); getScaledFrameAtTime(-1, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 480, 480) } finally { release() }
        } ?: throw IOException("sin foto")
        return ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 80, it) }.toByteArray()
    }

    // ---- la imagen de un momento, para la barra. El lector se queda abierto mientras sea el mismo vídeo ----
    private var lector: Pair<String, MediaMetadataRetriever>? = null
    @Synchronized
    fun fotograma(id: String, t: Double): ByteArray {
        if (lector?.first != id) { soltar(); lector = id to MediaMetadataRetriever().apply { setDataSource(ctx, uri(id)) } }
        val b = lector!!.second.getScaledFrameAtTime((t * 1_000_000).toLong(), MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 240, 240) ?: throw IOException("sin imagen")
        return ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, 70, it) }.toByteArray()
    }
    @Synchronized
    fun soltar() { lector?.second?.release(); lector = null }

    // ---- subtítulos cargados a mano: Android no deja mirar los que haya al lado, así que se guardan aquí para la próxima ----
    private fun carpeta(id: String): File {
        var clave = id
        try { val v = registrar(uri(id)); clave = "${v.getString("nombre")}|${v.getLong("bytes")}" } catch (e: SecurityException) { /* con su número vale */ }
        return File(ctx.filesDir, "subs/" + Integer.toHexString(clave.hashCode()))
    }
    private fun sub(f: File) = JSONObject().put("id", "fuera:" + f.name).put("idioma", "").put("nombre", f.name)

    fun mirar(id: String): JSONObject {
        val u = uri(id)
        try { cr.openFileDescriptor(u, "r")?.close() } catch (e: IOException) { throw Aviso("El vídeo ya no está donde estaba.") }
        val subs = JSONArray()
        carpeta(id).listFiles()?.sortedByDescending { it.lastModified() }?.forEach { subs.put(sub(it)) }
        // las pistas las cuenta el reproductor al abrirlo
        return JSONObject().put("dur", 0).put("audios", JSONArray()).put("subs", subs).put("directo", true)
    }
    fun cargarSub(id: String, uri: Uri): JSONObject {
        val v = registrar(uri)
        val nombre = v.getString("nombre").replace(Regex("[/\\\\]"), "_")
        if (nombre.substringAfterLast('.').lowercase() !in listOf("srt", "vtt", "ass", "ssa")) throw Aviso("Eso no son subtítulos. Valen srt, vtt, ass y ssa.")
        if (v.getLong("bytes") > 20_000_000) throw Aviso("Ese archivo es demasiado grande para ser unos subtítulos.")
        val f = File(carpeta(id).apply { mkdirs() }, nombre)
        cr.openInputStream(uri)!!.use { e -> f.outputStream().use { e.copyTo(it) } }
        return sub(f)
    }
    /** En base64, que la codificación la adivina la interfaz */
    fun sub(id: String, cual: String): String {
        val f = File(carpeta(id), File(cual.removePrefix("fuera:")).name)
        if (!f.isFile) throw Aviso("Esos subtítulos ya no están.")
        return android.util.Base64.encodeToString(f.readBytes(), android.util.Base64.NO_WRAP)
    }
}

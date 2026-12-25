package app.atomicplayer

import android.annotation.SuppressLint
import android.app.Activity
import android.app.PictureInPictureParams
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.provider.Settings
import android.util.Log
import android.util.Rational
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.roundToInt

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var videos: Videos
    private lateinit var cine: Cine
    private lateinit var tele: Tele
    @Volatile private var vtt = ""
    private val hilos = Executors.newCachedThreadPool()
    private val llegados = ArrayList<Uri>()   // «Abrir con» y «Compartir», a la espera de que la interfaz los pida
    private val esperan = HashMap<Int, Int>()   // qué petición espera a cada pantalla de Android
    @Volatile private var viendo = ""

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        volumeControlStream = AudioManager.STREAM_MUSIC
        videos = Videos(applicationContext)
        cine = Cine(this, { que, d -> aLaInterfaz("window.delCine && delCine('$que', ${if (d is String) JSONObject.quote(d) else d})") }, ::acomodar)
        tele = Tele(applicationContext) { aLaInterfaz("window.delaTele && delaTele(${it ?: "null"})") }
        if (estado == null) recoger(intent)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)   // para test/android.mjs
        web = WebView(this).apply {
            setBackgroundColor(0)   // mientras se ve un vídeo, la página es transparente
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.blockNetworkLoads = true
            settings.textZoom = 100
            webViewClient = Cliente()
            addJavascriptInterface(Puente(), "Nativo")
            loadUrl("$ORIGEN/")
        }
        setContentView(FrameLayout(this).apply { addView(cine.vista, MATCH_PARENT, MATCH_PARENT); addView(web, MATCH_PARENT, MATCH_PARENT) })
    }

    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        if (recoger(i)) aLaInterfaz("window.llegan && llegan()")
    }
    private fun recoger(i: Intent?): Boolean {
        @Suppress("DEPRECATION")
        val uris = when (i?.action) {
            Intent.ACTION_VIEW -> listOfNotNull(i.data)
            Intent.ACTION_SEND -> listOfNotNull(i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            else -> emptyList()
        }
        synchronized(llegados) { llegados += uris }
        return uris.isNotEmpty()
    }

    // ---- la pantalla mientras se ve un vídeo ----
    private var dentro = false
    @Suppress("DEPRECATION")
    private fun acomodar() {
        if (cine.suena && !cine.sonido) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (cine.abierto == dentro) return
        dentro = cine.abierto
        barras()
        if (!dentro) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        if (!dentro) brillo(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE)
    }
    private fun brillo(x: Float) { window.attributes = window.attributes.apply { screenBrightness = x } }
    private var partia = 0f
    /** Deslizando el dedo: «cuanto» es lo que se ha movido desde que empezó, en partes de la pantalla */
    private fun nivel(que: String, cuanto: Float, empieza: Boolean) {
        val audio = getSystemService(AudioManager::class.java)
        val tope = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        if (empieza) partia = if (que == "volumen") audio.getStreamVolume(AudioManager.STREAM_MUSIC) / tope.toFloat() else window.attributes.screenBrightness.takeIf { it >= 0 }
            ?: (Settings.System.getInt(contentResolver, Settings.System.SCREEN_BRIGHTNESS, 128) / 255f)
        val x = (partia + cuanto).coerceIn(0f, 1f)
        if (que == "brillo") brillo(max(.01f, x)) else try { audio.setStreamVolume(AudioManager.STREAM_MUSIC, (x * tope).roundToInt(), 0) } catch (e: SecurityException) { Log.w("AtomicPlayer", e) }   // «No molestar» puede no dejar
        aLaInterfaz("window.delCine && delCine('dice', '${if (que == "brillo") "Brillo" else "Volumen"} ${(x * 100).roundToInt()}')")
    }
    @Suppress("DEPRECATION")
    private fun barras() {
        window.decorView.systemUiVisibility = if (!dentro) 0 else View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
    }
    override fun onWindowFocusChanged(tiene: Boolean) { super.onWindowFocusChanged(tiene); if (tiene) barras() }

    private fun girar() {
        val tumbado = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
        requestedOrientation = if (tumbado) ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }
    private fun encoger() {
        if (!packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return
        val t = cine.tamano
        val forma = if (t.width == 0) 16f / 9 else (t.width * t.pixelWidthHeightRatio / t.height).coerceIn(.42f, 2.38f)   // más no deja Android
        try {
            enterPictureInPictureMode(PictureInPictureParams.Builder().setAspectRatio(Rational((forma * 1000).toInt(), 1000)).build())
        } catch (e: IllegalStateException) { Log.w("AtomicPlayer", e) }
    }
    /** Al salir con un vídeo en marcha se queda en pequeño */
    override fun onUserLeaveHint() { super.onUserLeaveHint(); if (cine.abierto && cine.suena && !cine.sonido) encoger() }
    override fun onPictureInPictureModeChanged(pequeno: Boolean, c: Configuration) {
        super.onPictureInPictureModeChanged(pequeno, c)
        aLaInterfaz("window.enPequeno && enPequeno($pequeno)")
    }
    override fun onStop() { if (!cine.sonido) cine.pausa(); super.onStop() }

    @Deprecated("La interfaz decide qué se cierra; si no queda nada, la app se va al fondo")
    override fun onBackPressed() = web.evaluateJavascript("!!window.atras && atras()") { if (it != "true") moveTaskToBack(true) }

    override fun onDestroy() {
        tele.soltar()
        hilos.shutdown()
        cine.soltar()
        videos.soltar()
        web.destroy()
        super.onDestroy()
    }

    /** Sirve la interfaz desde el APK y las fotos de los vídeos. No deja navegar a ningún otro sitio */
    private inner class Cliente : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean { salir(r.url.toString()); return true }

        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse {
            val nada = WebResourceResponse("text/plain", "utf-8", 404, "No existe", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            if (r.url.scheme != "https" || r.url.host != ORIGEN.substringAfter("//")) return nada
            val ruta = r.url.path.orEmpty()
            return try {
                if (ruta.startsWith("/foto/")) return WebResourceResponse("image/jpeg", null, ByteArrayInputStream(videos.foto(ruta.substringAfterLast('/'))))
                if (ruta.startsWith("/portada/")) return WebResourceResponse("image/jpeg", null, ByteArrayInputStream(videos.foto(ruta.substringAfterLast('/'), 1024)))
                if (ruta.startsWith("/fotograma/")) return WebResourceResponse("image/jpeg", null, ByteArrayInputStream(videos.fotograma(ruta.substringAfterLast('/'), r.url.getQueryParameter("t")?.toDoubleOrNull() ?: 0.0)))
                if (ruta.startsWith("/oido/")) {
                    val u = r.url
                    fun n(k: String) = u.getQueryParameter(k)?.toDoubleOrNull() ?: 0.0
                    return WebResourceResponse("application/octet-stream", null, Oido(applicationContext, videos.uri(ruta.substringAfterLast('/'))).abrir(n("t"), n("d"), n("a").toInt()))
                }
                val archivo = if (ruta == "/") "index.html" else ruta.removePrefix("/")
                val tipo = when (archivo.substringAfterLast('.')) {
                    "html" -> "text/html"
                    "css" -> "text/css"
                    "js" -> "text/javascript"
                    "svg" -> "image/svg+xml"
                    "png" -> "image/png"
                    "ttf" -> "font/ttf"
                    else -> "application/octet-stream"
                }
                WebResourceResponse(tipo, if (tipo.startsWith("text")) "utf-8" else null, assets.open(archivo))
            } catch (e: Exception) { nada }   // un vídeo roto no tiene foto, y ya está
        }

        override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { recreate(); return true }
    }

    private fun salir(url: String) {
        if (url.startsWith(Novedad.WEB)) try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) } catch (e: ActivityNotFoundException) { throw Aviso("No tienes navegador.") }
    }

    private fun responder(n: Int, hacer: () -> Any?) = hilos.execute {
        val r = JSONObject()
        try {
            r.put("datos", hacer() ?: JSONObject.NULL)
        } catch (e: Throwable) {
            if (e !is Aviso) Log.e("AtomicPlayer", "petición $n", e)
            r.put("error", when (e) {
                is Aviso -> e.message
                is SecurityException -> "Ya no tengo permiso para leerlo. Ábrelo otra vez."
                else -> "Algo ha fallado."
            })
        }
        aLaInterfaz("responder($n, $r)")
    }
    private fun aLaInterfaz(js: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript(js, null) }
    private fun lista(uris: List<Uri>) = JSONArray().apply { uris.forEach { put(videos.registrar(it)) } }

    private inner class Puente {
        private val memoria = getSharedPreferences("memoria", MODE_PRIVATE)
        @JavascriptInterface fun leer(k: String): String? = memoria.getString(k, null)
        @JavascriptInterface fun guardar(k: String, x: String) = memoria.edit().putString(k, x).apply()

        @JavascriptInterface
        fun pedir(n: Int, que: String, datos: String) {
            val d = JSONObject(datos)
            when (que) {
                "elegir" -> return runOnUiThread { pantalla(ELEGIR, n, "*/*", true) }
                "cargarSub" -> return runOnUiThread { pantalla(SUB, n, "*/*", false) }
                "pedirPermiso" -> return runOnUiThread { permiso(n) }
                // en el orden en que se piden: el resto va cada uno por su hilo
                "teleMandar" -> tele.mandar(d.getString("ns"), d.getString("para"), d.getString("texto"))
                "teleAlCerrar" -> tele.alCerrar(d.getString("ns"), d.getString("para"), d.getString("texto"))
                "teleSubs" -> vtt = d.getString("vtt")
                "teleSoltar" -> tele.soltar()
            }
            responder(n) {
                when (que) {
                    "biblioteca" -> JSONObject().put("videos", videos.todos()).put("carpetas", JSONArray()).put("permiso", videos.permiso()).put("audios", videos.permisoAudios())
                    "abiertos" -> lista(synchronized(llegados) { llegados.toList().also { llegados.clear() } })
                    "mirar" -> { viendo = d.getString("id"); videos.viendo = viendo; videos.mirar(viendo) }
                    "sub" -> videos.sub(d.getString("id"), d.getString("cual"))
                    "apps" -> JSONArray(APPS.map { (id, paquete) -> JSONObject().put("id", id).put("esta", paquete != null && packageManager.getLaunchIntentForPackage(paquete) != null) })
                    "pasar" -> pasar(d.getString("app"), d.optString("id").takeIf { !d.isNull("id") }, d.optString("texto"))
                    "novedad" -> Novedad.buscar()
                    "actualizar" -> { salir(d.getString("url")); null }
                    "teles" -> tele.buscar()
                    "teleConectar" -> { tele.conectar(d.getString("id")); null }
                    "telePreparar" -> preparar(d.getString("id"), d.getDouble("t"), d.getInt("audio"), d.getInt("como"))
                    "teleMandar", "teleAlCerrar", "teleSubs", "teleSoltar" -> null
                    else -> throw Aviso("No permitido")
                }
            }
        }

        @JavascriptInterface
        fun cine(orden: String, datos: String) = runOnUiThread {
            if (isDestroyed) return@runOnUiThread
            when (orden) {
                "girar" -> girar()
                "mini" -> encoger()
                "brillo", "volumen" -> JSONObject(datos).let { nivel(orden, it.getDouble("cuanto").toFloat(), it.getBoolean("empieza")) }
                else -> try { this@MainActivity.cine.orden(orden, JSONObject(datos), videos::uri) } catch (e: Aviso) { Log.w("AtomicPlayer", e) }
            }
        }
    }

    /** Lo que va a coger la tele: tal cual si se lo traga o, si no, cambiándole la caja por el camino */
    private fun preparar(id: String, t: Double, audio: Int, como: Int): JSONObject {
        val uri = videos.uri(id)
        val envasa = Envasa(applicationContext, uri)
        val d = envasa.mirar((t * 1e6).toLong())
        val tal = Envasa.tal(contentResolver.getType(uri).orEmpty(), d)
        val directo = tal.isNotEmpty() && audio == 0 && como == 0
        val tipo = if (directo) tal else if (d.video != null) "video/mp4" else "audio/mp4"
        val base = tele.base
        tele.sirve = { que, p ->
            when (que) {
                "tal" -> p.archivo(tipo) { ParcelFileDescriptor.AutoCloseInputStream(contentResolver.openFileDescriptor(uri, "r")) }
                "flujo" -> p.seguido(tipo)?.let { envasa.meter(d.clave, audio, d.video != null, it) }
                "subs" -> p.entero("text/vtt; charset=utf-8", vtt.toByteArray())
                "foto" -> p.entero("image/jpeg", videos.foto(id))
                else -> p.nada()
            }
        }
        val r = System.nanoTime().toString(36)   // cada vez otra dirección: que la tele no tire de lo que recuerda
        return JSONObject().put("directo", directo).put("de", if (directo) 0.0 else d.clave / 1e6).put("tipo", tipo).put("dur", videos.dura(uri)).put("pistas", Envasa.pistas(d))
            .put("url", base + (if (directo) "tal/" else "flujo/") + r).put("subs", base + "subs/" + r).put("foto", base + "foto/" + r)
    }

    /** Le pasa a otra app Atomic el vídeo o el texto. Devuelve lo que hay que contar */
    private fun pasar(app: String, id: String?, texto: String): String {
        val paquete = APPS[app] ?: throw Aviso("No permitido")
        val nombre = "Atomic " + app.replaceFirstChar(Char::uppercase)
        val abrir = packageManager.getLaunchIntentForPackage(paquete) ?: throw Aviso("$nombre no está instalada.")
        var dice = ""
        val i = when {
            id != null -> Intent(Intent.ACTION_SEND).setPackage(paquete).setType(contentResolver.getType(videos.uri(id)) ?: "video/*").putExtra(Intent.EXTRA_STREAM, videos.uri(id))
                .apply { clipData = ClipData.newRawUri("", videos.uri(id)) }.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            app == "download" && texto.isNotEmpty() -> Intent(Intent.ACTION_SEND).setClassName(paquete, "$paquete.CompartirActivity").setType("text/plain").putExtra(Intent.EXTRA_TEXT, texto)
                .also { dice = "Se lo he pasado a Atomic Download. Lo bajado sale aquí solo." }
            else -> abrir.also {
                if (texto.isNotEmpty()) {
                    getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("", texto))
                    dice = "Título copiado: $texto. Pégalo en el buscador de $nombre."
                }
            }
        }
        try { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: ActivityNotFoundException) { throw Aviso("No he podido abrir $nombre. Puede que sea una versión vieja.") }
        return dice
    }

    // ---- lo que pregunta Android ----
    private fun esperar(cual: Int, n: Int) { esperan.put(cual, n)?.let { viejo -> responder(viejo) { if (cual == ELEGIR) JSONArray() else null } } }
    private fun pantalla(cual: Int, n: Int, tipo: String, varios: Boolean) {
        esperar(cual, n)
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(tipo).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, varios)
                .apply { if (cual == ELEGIR) putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("video/*", "audio/*")) }
                .addFlags(Intent.FLAG_ACTIVITY_NO_USER_ACTION), cual)   // que no se quede en pequeño
        } catch (e: ActivityNotFoundException) {
            esperan.remove(cual)
            responder(n) { throw Aviso("Este móvil no tiene selector de archivos.") }
        }
    }
    @Deprecated("Suficiente para una sola pantalla")
    override fun onActivityResult(cual: Int, resultado: Int, datos: Intent?) {
        val n = esperan.remove(cual) ?: return
        val varios = datos?.clipData
        val uris = if (resultado != RESULT_OK) emptyList() else if (varios != null) (0 until varios.itemCount).map { varios.getItemAt(it).uri } else listOfNotNull(datos?.data)
        val id = viendo
        responder(n) { if (cual == ELEGIR) lista(uris) else uris.firstOrNull()?.let { videos.cargarSub(id, it) } }
    }

    private var pedido = 0L
    private fun permiso(n: Int) {
        if (videos.permiso() && videos.permisoAudios()) return responder(n) { true }
        esperar(PERMISO, n)
        pedido = System.currentTimeMillis()
        requestPermissions(videos.permisos, PERMISO)
    }
    override fun onRequestPermissionsResult(cual: Int, p: Array<String>, r: IntArray) {
        val n = esperan.remove(cual) ?: return
        val si = videos.permiso()
        // dicho que no dos veces, Android ya no pregunta: solo queda ir a los ajustes
        if (!(si && videos.permisoAudios()) && System.currentTimeMillis() - pedido < 400) startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        responder(n) { si }
    }

    companion object {
        private const val ELEGIR = 2
        private const val SUB = 3
        private const val PERMISO = 4
        private const val ORIGEN = "https://atomicplayer.invalid"
        /** Sub y Elo solo existen para ordenador */
        private val APPS = linkedMapOf("download" to "app.atomicdownload", "sub" to null, "convert" to "app.atomicconvert", "send" to "app.atomicsend", "elo" to null, "log" to "app.atomiclog", "french" to "app.atomicfrench")
    }
}

package app.atomicplayer

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.PowerManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager
import kotlin.concurrent.thread

/** Los mensajes de un Chromecast: protobuf con los seis campos que se usan. Lo mismo que en logica/tele.ts */
class Mensaje(val ns: String, val de: String, val para: String, val texto: String) {
    fun empaquetar(): ByteArray {
        val s = ByteArrayOutputStream()
        fun largo(x: Int) { var n = x; while (n > 127) { s.write(n and 127 or 128); n = n ushr 7 }; s.write(n) }
        fun campo(c: Int, t: String) { val b = t.toByteArray(); s.write(c shl 3 or 2); largo(b.size); s.write(b) }
        s.write(8); s.write(0)
        campo(2, de); campo(3, para); campo(4, ns)
        s.write(40); s.write(0)
        campo(6, texto)
        val n = s.size()
        return byteArrayOf((n shr 24).toByte(), (n shr 16).toByte(), (n shr 8).toByte(), n.toByte()) + s.toByteArray()
    }
    companion object {
        fun leer(b: ByteArray): Mensaje {
            val c = HashMap<Int, String>()
            var p = 0
            fun largo(): Int { var r = 0; var k = 0; while (true) { val x = b[p++].toInt(); r = r or ((x and 127) shl k); k += 7; if (x and 128 == 0 || k > 63) return r } }
            while (p < b.size) {
                val k = largo()
                when (k and 7) {
                    0 -> largo()
                    2 -> { val n = largo(); if (n < 0 || p + n > b.size) throw IOException("mensaje roto"); c[k shr 3] = String(b, p, n); p += n }
                    else -> throw IOException("mensaje raro")
                }
            }
            return Mensaje(c[4].orEmpty(), c[2].orEmpty(), c[3].orEmpty(), c[6].orEmpty())
        }
    }
}

/** La conexión con la tele y el servidor del que ella coge el vídeo. Solo existe mientras se usa. Lo que se dicen lo decide logica/tele.ts */
class Tele(private val ctx: Context, private val cuenta: (JSONObject?) -> Unit) {
    private class Vista(val nombre: String, val modelo: String, val ip: InetAddress, val puerto: Int)
    private class Conexion(val s: SSLSocket, val web: ServerSocket, val base: String, val llave: String) { @Volatile var adios: ByteArray? = null; val sale = Executors.newSingleThreadExecutor() }
    private val vistas = ConcurrentHashMap<String, Vista>()
    @Volatile private var c: Conexion? = null
    /** Lo único que se puede coger: lo que se ha mandado */
    @Volatile var sirve: ((String, Peticion) -> Unit)? = null
    private val despierto = ctx.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AtomicPlayer:tele").apply { setReferenceCounted(false) }
    @Suppress("DEPRECATION")
    private val wifi = ctx.applicationContext.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "AtomicPlayer:tele").apply { setReferenceCounted(false) }

    /** Android busca; aquí se espera un par de segundos a ver quién contesta */
    @Synchronized
    fun buscar(): JSONArray {
        val hay = ConcurrentHashMap<String, Vista>()
        val fija = Regex("(.+)@([\\d.]+):(\\d+)").matchEntire(BuildConfig.TELE)   // solo en las pruebas
        if (fija != null) fija.destructured.let { (n, ip, p) -> hay["fija"] = Vista(n, "", InetAddress.getByName(ip), p.toInt()) }
        val nsd = ctx.getSystemService(NsdManager::class.java)
        val uno = Executors.newSingleThreadExecutor()   // de una en una: Android no deja preguntar por dos a la vez
        val oye = object : NsdManager.DiscoveryListener {
            override fun onServiceFound(i: NsdServiceInfo) = try { uno.execute { resolver(nsd, i)?.let { (id, v) -> hay[id] = v } } } catch (e: java.util.concurrent.RejectedExecutionException) { /* ya no se busca */ }
            override fun onServiceLost(i: NsdServiceInfo) = Unit
            override fun onDiscoveryStarted(t: String) = Unit
            override fun onDiscoveryStopped(t: String) = Unit
            override fun onStartDiscoveryFailed(t: String, e: Int) { Log.w("AtomicPlayer", "no puedo buscar teles: $e") }
            override fun onStopDiscoveryFailed(t: String, e: Int) = Unit
        }
        try {
            nsd.discoverServices("_googlecast._tcp", NsdManager.PROTOCOL_DNS_SD, oye)
            Thread.sleep(if (fija != null) 300 else 2500)
            nsd.stopServiceDiscovery(oye)
        } catch (e: IllegalArgumentException) { Log.w("AtomicPlayer", e) }
        uno.shutdown()
        uno.awaitTermination(2, TimeUnit.SECONDS)
        vistas += hay
        return JSONArray(hay.map { (id, v) -> JSONObject().put("id", id).put("nombre", v.nombre).put("modelo", v.modelo) })
    }
    @Suppress("DEPRECATION")
    private fun resolver(nsd: NsdManager, i: NsdServiceInfo): Pair<String, Vista>? {
        val listo = CountDownLatch(1)
        var sale: Pair<String, Vista>? = null
        nsd.resolveService(i, object : NsdManager.ResolveListener {
            override fun onResolveFailed(i: NsdServiceInfo, e: Int) = listo.countDown()
            override fun onServiceResolved(i: NsdServiceInfo) {
                fun dato(k: String) = i.attributes[k]?.let { String(it) }
                i.host?.let { sale = (dato("id") ?: i.serviceName) to Vista(dato("fn") ?: i.serviceName, dato("md").orEmpty(), it, i.port) }
                listo.countDown()
            }
        })
        listo.await(2, TimeUnit.SECONDS)
        return sale
    }

    fun conectar(id: String) {
        soltar()
        val v = vistas[id] ?: throw Aviso("Esa tele ya no está. Búscala otra vez.")
        // su certificado se lo firma ella misma: no hay con qué comprobarlo, y así lo hacen todos. Solo vale para esta conexión
        val todos = @Suppress("CustomX509TrustManager") object : X509TrustManager {
            @Suppress("TrustAllX509TrustManager") override fun checkClientTrusted(c: Array<X509Certificate>, a: String) = Unit
            @Suppress("TrustAllX509TrustManager") override fun checkServerTrusted(c: Array<X509Certificate>, a: String) = Unit
            override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
        }
        val s: SSLSocket
        try {
            val pelado = Socket().apply { connect(InetSocketAddress(v.ip, v.puerto), 6000); soTimeout = 6000; tcpNoDelay = true }
            s = SSLContext.getInstance("TLS").apply { init(null, arrayOf(todos), null) }.socketFactory.createSocket(pelado, v.ip.hostAddress, v.puerto, true) as SSLSocket
            s.startHandshake()
        } catch (e: IOException) { Log.w("AtomicPlayer", e); throw Aviso("No puedo hablar con la tele. Mira que esté encendida y en la misma wifi.") }
        s.soTimeout = 20_000   // late cada cinco segundos: si calla tanto, es que no está
        val llave = "/" + ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) } + "/"   // sin ella, nadie más de la wifi puede coger nada
        val web = ServerSocket(0, 20, if (BuildConfig.DEBUG) null else s.localAddress)   // en el emulador se entra por otro lado
        val casa = s.localAddress.hostAddress!!.substringBefore('%').let { if (':' in it) "[$it]" else it }
        val yo = Conexion(s, web, "http://$casa:${web.localPort}$llave", llave)
        c = yo
        despierto.acquire(6 * 3600_000L)
        wifi.acquire()
        thread(name = "tele") { leer(yo) }
        thread(name = "tele-late") { while (c === yo) { mandar(LATIDO, "receiver-0", "{\"type\":\"PING\"}"); try { Thread.sleep(5000) } catch (e: InterruptedException) { break } } }
        thread(name = "tele-web") { try { while (true) web.accept().let { thread(name = "tele-da") { atender(it, yo) } } } catch (e: IOException) { /* cerrado */ } }
    }
    private fun leer(yo: Conexion) {
        try {
            val e = DataInputStream(yo.s.inputStream.buffered())
            while (true) {
                val n = e.readInt()
                if (n < 0 || n > 1 shl 20) throw IOException("mensaje demasiado grande")
                val m = Mensaje.leer(ByteArray(n).also(e::readFully))
                if (m.ns == LATIDO) { if ("PING" in m.texto) mandar(LATIDO, m.de, "{\"type\":\"PONG\"}") } else cuenta(JSONObject().put("ns", m.ns).put("de", m.de).put("texto", m.texto))
            }
        } catch (e: Exception) {
            if (c !== yo) return
            Log.i("AtomicPlayer", "la tele se ha ido: $e")
            yo.adios = null
            soltar()
            cuenta(null)
        }
    }
    val base get() = c?.base ?: throw Aviso("Ya no estoy conectado a la tele.")
    fun mandar(ns: String, para: String, texto: String) { c?.let { escribir(it, Mensaje(ns, YO, para, texto).empaquetar()) } }
    private fun escribir(yo: Conexion, b: ByteArray) = try { yo.sale.execute { try { yo.s.outputStream.run { write(b); flush() } } catch (e: IOException) { try { yo.s.close() } catch (e: IOException) { /* ya */ } } } } catch (e: java.util.concurrent.RejectedExecutionException) { /* se acaba de soltar */ }
    fun alCerrar(ns: String, para: String, texto: String) { c?.adios = Mensaje(ns, YO, para, texto).empaquetar() }
    fun soltar() {
        val yo = synchronized(this.vistas) { c.also { c = null } } ?: return
        yo.adios?.let { escribir(yo, it) }
        escribir(yo, Mensaje(CONEXION, YO, "receiver-0", "{\"type\":\"CLOSE\"}").empaquetar())
        yo.sale.execute { try { yo.s.close() } catch (e: IOException) { /* ya */ } }
        yo.sale.shutdown()
        try { yo.web.close() } catch (e: IOException) { /* ya */ }
        sirve = null
        if (despierto.isHeld) despierto.release()
        if (wifi.isHeld) wifi.release()
    }

    // ---- el servidor: lo justo para que la tele coja el vídeo a trozos ----
    class Peticion(private val s: Socket, val metodo: String, val datos: Map<String, String>, private val rango: String?) {
        private val sale = s.outputStream
        private fun cabeza(estado: String, vararg mas: String) = sale.write(("HTTP/1.1 $estado\r\n" + (listOf("Access-Control-Allow-Origin: *", "Access-Control-Allow-Headers: Content-Type, Accept-Encoding, Range",
            "Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges", "Connection: close") + mas).joinToString("\r\n") + "\r\n\r\n").toByteArray())
        fun nada(estado: String = "404 Not Found") = cabeza(estado, "Content-Length: 0")
        fun entero(tipo: String, b: ByteArray) { cabeza("200 OK", "Content-Type: $tipo", "Content-Length: ${b.size}"); if (metodo != "HEAD") sale.write(b) }
        /** Lo que se va haciendo: no se sabe cuánto ocupará */
        fun seguido(tipo: String): java.io.OutputStream? { cabeza("200 OK", "Content-Type: $tipo", "Cache-Control: no-store"); return if (metodo == "HEAD") null else sale }
        fun archivo(tipo: String, abrir: () -> java.io.FileInputStream) = abrir().use { e ->
            val r = trozo(rango, e.channel.size())
            if (r == null) return@use cabeza("416 Range Not Satisfiable", "Content-Range: bytes */${e.channel.size()}", "Content-Length: 0")
            cabeza(if (rango != null) "206 Partial Content" else "200 OK", "Content-Type: $tipo", "Accept-Ranges: bytes", "Content-Length: ${r.last - r.first + 1}", "Content-Range: bytes ${r.first}-${r.last}/${e.channel.size()}")
            if (metodo == "HEAD") return@use
            e.channel.position(r.first)
            val b = ByteArray(256 * 1024)
            var quedan = r.last - r.first + 1
            while (quedan > 0) { val n = e.read(b, 0, minOf(quedan, b.size.toLong()).toInt()); if (n < 0) break; sale.write(b, 0, n); quedan -= n }
        }
    }
    private fun atender(s: Socket, yo: Conexion) = try {
        s.use {
            s.soTimeout = 15_000
            val lineas = cabecera(s.inputStream)
            val (metodo, ruta) = lineas.first().split(' ')
            val p = Peticion(s, metodo, ruta.substringAfter('?', "").split('&').filter { '=' in it }.associate { it.substringBefore('=') to it.substringAfter('=') },
                lineas.firstOrNull { it.startsWith("range:", true) }?.substringAfter(':')?.trim())
            val da = sirve
            when {
                c !== yo || !ruta.startsWith(yo.llave) || da == null -> p.nada()
                metodo == "OPTIONS" -> p.nada("204 No Content")
                else -> { cuenta(JSONObject().put("ns", "visto").put("de", "").put("texto", "")); da(ruta.removePrefix(yo.llave).substringBefore('/'), p) }
            }
        }
    } catch (e: Exception) { Log.i("AtomicPlayer", "la tele ha dejado de leer: $e") }   // al saltar o parar corta: es lo normal

    companion object {
        private const val YO = "sender-0"
        private const val LATIDO = "urn:x-cast:com.google.cast.tp.heartbeat"
        private const val CONEXION = "urn:x-cast:com.google.cast.tp.connection"
        fun cabecera(e: InputStream): List<String> {
            val b = ByteArrayOutputStream()
            var fin = 0
            while (fin < 4) {
                val x = e.read()
                if (x < 0 || b.size() > 16384) throw IOException("petición rota")
                b.write(x)
                fin = if (x == (if (fin % 2 == 0) 13 else 10)) fin + 1 else if (x == 13) 1 else 0
            }
            return b.toString("UTF-8").trim().split("\r\n")
        }
        /** De «bytes=10-» a qué trozo es. null si se sale */
        fun trozo(rango: String?, tam: Long): LongRange? {
            val (de, a) = Regex("bytes=(\\d*)-(\\d*)").matchEntire(rango.orEmpty())?.destructured ?: return if (tam > 0) 0 until tam else null
            val r = if (de.isNotEmpty()) de.toLong()..(a.toLongOrNull() ?: (tam - 1)).coerceAtMost(tam - 1) else if (a.isNotEmpty()) (tam - a.toLong()).coerceAtLeast(0) until tam else 0 until tam
            return r.takeIf { !it.isEmpty() }
        }
    }
}

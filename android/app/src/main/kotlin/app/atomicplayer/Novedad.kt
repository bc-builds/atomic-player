package app.atomicplayer

import android.os.Build
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Mira en GitHub si hay una versión más nueva. Es lo único para lo que la app usa internet. */
object Novedad {
    const val WEB = "https://github.com/bc-builds/"

    fun buscar(): JSONObject? {
        if (BuildConfig.REPOSITORIO.isEmpty()) return null
        val c = URL("${BuildConfig.API}/repos/${BuildConfig.REPOSITORIO}/releases?per_page=30").openConnection() as HttpURLConnection
        return try {
            c.connectTimeout = 10_000
            c.readTimeout = 10_000
            c.setRequestProperty("Accept", "application/vnd.github+json")
            if (c.responseCode != 200) null else elegir(JSONArray(c.inputStream.bufferedReader().readText()))
        } catch (e: IOException) {
            null  // sin red: otra vez será
        } catch (e: JSONException) {
            null  // la wifi de un hotel contesta con su propia página
        } finally {
            c.disconnect()
        }
    }

    /** La más nueva que traiga APK para este móvil. Las que solo llevan el instalador de Windows no son para aquí */
    private fun elegir(lista: JSONArray): JSONObject? {
        var mejor: JSONObject? = null
        for (i in 0 until lista.length()) {
            val r = lista.getJSONObject(i)
            val version = r.getString("tag_name").removePrefix("v")
            if (r.optBoolean("draft") || r.optBoolean("prerelease") || !esMasNueva(version, mejor?.getString("version") ?: BuildConfig.VERSION_NAME)) continue
            val adjuntos = r.getJSONArray("assets")
            val apk = (0 until adjuntos.length()).map { adjuntos.getJSONObject(it) }
                .firstOrNull { it.getString("name").endsWith("${Build.SUPPORTED_ABIS[0]}.apk") } ?: continue
            mejor = JSONObject().put("version", version).put("url", apk.getString("browser_download_url"))
        }
        return mejor
    }

    /** Por números: la 0.1.10 es más nueva que la 0.1.9 */
    private fun esMasNueva(a: String, b: String): Boolean {
        fun n(v: String) = v.split('.').map { it.toIntOrNull() ?: 0 }
        val x = n(a)
        val y = n(b)
        for (i in 0 until maxOf(x.size, y.size)) {
            val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
            if (d != 0) return d > 0
        }
        return false
    }
}

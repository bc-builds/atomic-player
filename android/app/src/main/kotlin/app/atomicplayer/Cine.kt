package app.atomicplayer

import android.app.Activity
import android.content.Context
import android.media.MediaMetadata
import android.media.VolumeProvider
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.Gravity
import android.view.SurfaceView
import android.view.View
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import io.github.anilbeesetti.nextlib.media3ext.ffdecoder.NextRenderersFactory
import org.json.JSONArray
import org.json.JSONObject

/** Lo de siempre, con las voces claras y el modo noche por el camino */
@OptIn(UnstableApi::class)
private class Piezas(ctx: Context, private val sonidos: Sonido) : NextRenderersFactory(ctx) {
    override fun buildAudioSink(ctx: Context, decimales: Boolean, velocidadSuya: Boolean): AudioSink =
        DefaultAudioSink.Builder(ctx).setEnableFloatOutput(decimales).setEnableAudioOutputPlaybackParameters(velocidadSuya).setAudioProcessors(arrayOf(sonidos)).build()
}

/** La imagen, por detrás de la página. Lo que pasa se lo cuenta a CineMovil (ui/cine.ts) */
@OptIn(UnstableApi::class)
class Cine(private val ctx: Context, private val cuenta: (String, Any) -> Unit, private val cambia: () -> Unit) : Player.Listener {
    private val superficie = SurfaceView(ctx)
    /** Encoge la imagen para que quepa entera sin deformarse */
    val vista = object : FrameLayout(ctx) {
        override fun onMeasure(w: Int, h: Int) {
            val a = MeasureSpec.getSize(w) - paddingLeft - paddingRight
            val b = MeasureSpec.getSize(h) - paddingTop - paddingBottom
            val p = superficie.layoutParams
            // llenando se sale por dos lados; si no, cabe entera
            if (forma > 0 && a > 0 && b > 0) if ((a / forma <= b) != llena) { p.width = a; p.height = (a / forma).toInt() } else { p.width = (b * forma).toInt(); p.height = b }
            super.onMeasure(w, h)
        }
    }.apply {
        setBackgroundColor(0xFF000000.toInt())
        addView(superficie, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER))
        visibility = View.INVISIBLE
    }
    private var forma = 0f
    private var llena = false
    private val sonidos = Sonido()
    var tamano = VideoSize.UNKNOWN; private set
    private val p = ExoPlayer.Builder(ctx, Piezas(ctx, sonidos).setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON).setEnableDecoderFallback(true))
        .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true)
        .setHandleAudioBecomingNoisy(true).setWakeMode(C.WAKE_MODE_LOCAL).build()
    /** Para los cascos, el reloj y los botones de la ventana pequeña */
    private val sesion = MediaSession(ctx, "Atomic Player").apply {
        setCallback(object : MediaSession.Callback() {
            override fun onPlay() { if (enTele) mando("play") else p.play() }
            override fun onPause() { if (enTele) mando("pausa") else p.pause() }
            override fun onSeekTo(ms: Long) { if (enTele) mando("ir", ms / 1000.0) else p.seekTo(ms) }
            override fun onSkipToNext() = cuenta("siguiente", 0)
            override fun onSkipToPrevious() = cuenta("anterior", 0)
            override fun onFastForward() { if (!enTele) p.seekTo(p.currentPosition + 10_000) }
            override fun onRewind() { if (!enTele) p.seekTo(maxOf(0, p.currentPosition - 10_000)) }
        })
    }
    private val reloj = Handler(Looper.getMainLooper())
    private var audio = 0   // el que toca al abrir
    var abierto = false; private set
    val suena get() = p.isPlaying
    /** Un audio, o un videoclip sin la imagen: sigue sonando con la app fuera o la pantalla apagada */
    var sonido = false; private set
    private var titulo = ""
    // entre una canción y la siguiente no suena nada: que el móvil no se duerma justo ahí
    private val despierto = ctx.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AtomicPlayer:siguiente").apply { setReferenceCounted(false) }
    private val callar = Runnable { Sonando.quitar(ctx) }

    init {
        p.setVideoSurfaceView(superficie)
        p.addListener(this)
    }

    fun orden(que: String, d: JSONObject, uri: (String) -> Uri) {
        when (que) {
            "abrir" -> {
                abierto = true
                sonido = d.optBoolean("sonido")
                titulo = d.optString("titulo")
                audio = d.optInt("audio")
                forma = 0f
                tamano = VideoSize.UNKNOWN
                p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().clearOverrides().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, sonido).build()
                superficie.visibility = if (sonido) View.INVISIBLE else View.VISIBLE
                p.setMediaItem(MediaItem.fromUri(uri(d.getString("id"))), (d.optDouble("desde", 0.0) * 1000).toLong())
                p.prepare()
                p.play()
                vista.visibility = View.VISIBLE
                sesion.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, titulo).build())
                sesion.isActive = true
                reloj.removeCallbacksAndMessages(null)
                latir()
                if (sonido) Sonando.poner(ctx, sesion.sessionToken, titulo) else callar.run()
            }
            // un videoclip: sin la imagen es una canción más, y ni se molesta en descifrarla
            "caratula" -> if (abierto) {
                sonido = d.getBoolean("si")
                p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, sonido).build()
                superficie.visibility = if (sonido) View.INVISIBLE else View.VISIBLE
                if (sonido) Sonando.poner(ctx, sesion.sessionToken, titulo) else callar.run()
                contar()
            }
            "play" -> { if (p.playbackState == Player.STATE_ENDED) p.seekTo(0); p.play() }
            "pausa" -> p.pause()
            "ir" -> { p.seekTo((d.getDouble("t") * 1000).toLong()); contar() }
            "sonido" -> sonidos.modo = d.optString("m")
            "ganancia" -> sonidos.ganar(d.getDouble("db"), d.getBoolean("ya"))
            "llenar" -> { llena = d.getBoolean("si"); vista.requestLayout() }
            // la lista de frases ocupa un lado: la imagen se aparta
            "hueco" -> vista.setPadding(0, (vista.height * d.getDouble("arriba")).toInt(), (vista.width * d.getDouble("derecha")).toInt(), (vista.height * d.getDouble("abajo")).toInt())
            "velocidad" -> p.setPlaybackSpeed(d.getDouble("x").toFloat())
            "audio" -> elegir(C.TRACK_TYPE_AUDIO, d.getInt("n"))
            "dentro" -> elegir(C.TRACK_TYPE_TEXT, d.getInt("n"))
            "tele" -> laTele(d)
            "cerrar" -> {
                abierto = false
                reloj.removeCallbacksAndMessages(null)
                p.stop()
                p.clearMediaItems()
                sesion.isActive = false
                vista.visibility = View.INVISIBLE
                // al pasar de canción se cierra una y se abre otra: el servicio aguanta ese rato, que desde el fondo Android no deja volver a empezarlo
                if (sonido) reloj.postDelayed(callar, 5000)
            }
        }
        cambia()
    }
    // ---- mientras se ve en la tele: aquí queda el aviso con sus mandos, y los botones de volumen son los de ella ----
    private var enTele = false
    private fun mando(que: String, x: Double = 0.0) = cuenta("mando", JSONObject().put("que", que).put("x", x))
    private val suVolumen = object : VolumeProvider(VOLUME_CONTROL_RELATIVE, 20, 10) { override fun onAdjustVolume(d: Int) { if (d != 0) mando("volumen", d.toDouble()) } }
    private fun laTele(d: JSONObject) {
        val si = d.has("nombre")
        if (si != enTele) {
            enTele = si
            if (si) sesion.setPlaybackToRemote(suVolumen) else sesion.setPlaybackToLocal(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).build())
            (ctx as? Activity)?.mediaController = if (si) sesion.controller else null
        }
        val que = d.optString("titulo")
        if (abierto) return   // ya manda otra vez el reproductor de aquí
        reloj.removeCallbacks(callar)
        if (que.isEmpty()) { sesion.isActive = false; reloj.postDelayed(callar, 5000); return }
        sesion.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, que).putString(MediaMetadata.METADATA_KEY_ARTIST, d.getString("nombre")).putLong(MediaMetadata.METADATA_KEY_DURATION, (d.getDouble("dur") * 1000).toLong()).build())
        sesion.setPlaybackState(PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .setState(if (d.getBoolean("parado")) PlaybackState.STATE_PAUSED else PlaybackState.STATE_PLAYING, (d.getDouble("t") * 1000).toLong(), 1f).build())
        sesion.isActive = true
        Sonando.poner(ctx, sesion.sessionToken, que, "En " + d.getString("nombre"))
    }
    fun pausa() = p.pause()
    fun soltar() { reloj.removeCallbacksAndMessages(null); callar.run(); if (despierto.isHeld) despierto.release(); sesion.release(); p.release() }

    private class Una(val grupo: Tracks.Group, val i: Int) { val f: Format get() = grupo.getTrackFormat(i) }
    private fun pistas(tipo: Int) = p.currentTracks.groups.filter { it.type == tipo }.flatMap { g -> (0 until g.length).map { Una(g, it) } }
    private fun elegir(tipo: Int, n: Int) {
        val b = p.trackSelectionParameters.buildUpon().clearOverridesOfType(tipo)
        val u = pistas(tipo).getOrNull(n)
        if (tipo == C.TRACK_TYPE_TEXT) b.setTrackTypeDisabled(tipo, u == null)
        if (u != null) b.setOverrideForType(TrackSelectionOverride(u.grupo.mediaTrackGroup, u.i))
        p.trackSelectionParameters = b.build()
        if (tipo == C.TRACK_TYPE_TEXT) cuenta("letra", "")
    }

    override fun onTracksChanged(t: Tracks) {
        val au = pistas(C.TRACK_TYPE_AUDIO)
        if (au.isEmpty() && t.groups.isEmpty()) return
        if (audio > 0) { val n = audio; audio = 0; elegir(C.TRACK_TYPE_AUDIO, n) }
        // los de los DVD y Blu-ray son dibujos, no letras
        val dibujos = Regex("pgs|vobsub|dvbsub", RegexOption.IGNORE_CASE)
        fun una(n: Int, f: Format) = JSONObject().put("n", n).put("idioma", f.language ?: "").put("titulo", f.label ?: "").put("codec", f.codecs ?: f.sampleMimeType ?: "")
        cuenta("pistas", JSONObject()
            .put("audios", JSONArray(au.mapIndexed { n, u -> una(n, u.f) }))
            .put("subs", JSONArray(pistas(C.TRACK_TYPE_TEXT).mapIndexed { n, u -> n to u.f }.filter { (_, f) -> !dibujos.containsMatchIn("${f.sampleMimeType} ${f.codecs}") }.map { (n, f) -> una(n, f) })))
    }
    override fun onCues(c: CueGroup) { if (abierto) cuenta("letra", c.cues.mapNotNull { it.text?.toString()?.trim() }.filter { it.isNotEmpty() }.joinToString("\n")) }
    override fun onVideoSizeChanged(v: VideoSize) {
        if (v.width == 0 || v.height == 0) return
        tamano = v
        forma = v.width * v.pixelWidthHeightRatio / v.height
        vista.requestLayout()
        cambia()
    }
    override fun onPlayerError(e: PlaybackException) {
        Log.w("AtomicPlayer", "no va: ${e.errorCodeName}", e)
        cuenta("error", if (e.errorCode == PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND || e.errorCode == PlaybackException.ERROR_CODE_IO_NO_PERMISSION) "El vídeo ya no está donde estaba." else "No puedo con este ${if (sonido) "audio" else "vídeo"}. Puede que esté dañado.")
    }
    override fun onPlaybackStateChanged(e: Int) { if (e == Player.STATE_ENDED && abierto) { if (sonido) despierto.acquire(15_000); contar(); cuenta("fin", 0) } }
    override fun onEvents(j: Player, e: Player.Events) { if (abierto) { contar(); cambia() } }

    private fun latir() { contar(true); reloj.postDelayed(::latir, 250) }
    private fun contar(latido: Boolean = false) {
        val acabado = p.playbackState == Player.STATE_ENDED
        val parado = !p.playWhenReady || acabado || p.playerError != null
        cuenta("estado", JSONObject().put("t", p.currentPosition / 1000.0).put("dur", if (p.duration == C.TIME_UNSET) 0 else p.duration / 1000.0).put("parado", parado)
            .put("cargando", p.playerError == null && !acabado && p.playbackState != Player.STATE_READY))
        if (latido) return   // al sistema solo cuando cambia algo: el tiempo ya lo cuenta él
        sesion.setPlaybackState(PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_FAST_FORWARD or PlaybackState.ACTION_REWIND or (if (sonido) PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS else 0L))
            .setState(if (parado) PlaybackState.STATE_PAUSED else PlaybackState.STATE_PLAYING, p.currentPosition, p.playbackParameters.speed).build())
    }
}

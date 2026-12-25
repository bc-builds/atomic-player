package app.atomicplayer

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.session.MediaSession
import android.os.IBinder
import android.util.Log

/** Mientras suena un audio o se ve en la tele, el aviso con los mandos. Sin él, Android corta el sonido al rato de salir de la app */
class Sonando : Service() {
    override fun onBind(i: Intent?): IBinder? = null
    override fun onStartCommand(i: Intent?, f: Int, n: Int): Int {
        startForeground(1, aviso, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        marcha = true
        if (!quiere) stopSelf()   // se ha cerrado antes de llegar aquí. Aun así Android exige haberlo empezado
        return START_NOT_STICKY
    }
    override fun onDestroy() { marcha = false; super.onDestroy() }
    companion object {
        private lateinit var aviso: Notification
        private var quiere = false
        private var marcha = false
        fun poner(ctx: Context, sesion: MediaSession.Token, titulo: String, donde: String = "Atomic Player") {
            val avisos = ctx.getSystemService(NotificationManager::class.java)
            avisos.createNotificationChannel(NotificationChannel("sonando", "Lo que suena", NotificationManager.IMPORTANCE_LOW))
            val abrir = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_MAIN), PendingIntent.FLAG_IMMUTABLE)
            aviso = Notification.Builder(ctx, "sonando").setSmallIcon(R.drawable.icono_mono).setContentTitle(titulo).setContentText(donde).setContentIntent(abrir)
                .setVisibility(Notification.VISIBILITY_PUBLIC).setOngoing(true).setStyle(Notification.MediaStyle().setMediaSession(sesion)).build()
            val ya = quiere
            quiere = true
            if (ya) avisos.notify(1, aviso) else try { ctx.startForegroundService(Intent(ctx, Sonando::class.java)) } catch (e: IllegalStateException) { quiere = false; Log.w("AtomicPlayer", e) }
        }
        fun quitar(ctx: Context) { quiere = false; if (marcha) { ctx.stopService(Intent(ctx, Sonando::class.java)) } }
    }
}

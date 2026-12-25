<img src="ui/logo.svg" width="120" alt="Logo de Atomic Player">

# Atomic Player

Reproductor de vídeo y música personal, conectado con las demás apps Atomic. No se sube nada a ningún sitio.
La misma interfaz sirve para el **ordenador** (Electron) y para **Android** (APK en `android/`).

- **Biblioteca sola:** junta tus vídeos y lo que dejan las otras apps Atomic, con filtros por origen y buscador.
- **Sigue donde ibas**, aunque lo cambies de carpeta, y al acabar un episodio pasa al siguiente.
- **Abre casi todo:** mp4, mkv, webm, mov, avi, wmv, flv, mpg, ts… Lo que el aparato no entiende se convierte al vuelo, sin esperar.
- **Música y audios:** mp3, m4a, flac, wav, ogg, wma… Al acabar uno pone el siguiente de su carpeta y, en el móvil, sigue con la pantalla apagada.
- **Series juntas,** la imagen de cada momento al pasar por la barra, y la intro se encuentra sola comparando el sonido de dos episodios. También puedes marcarla tú.
- **Subtítulos** de dentro o de fuera (srt, vtt, ass), dos a la vez si quieres, y se pueden adelantar o retrasar. Los sueltos que no cuadran se cuadran solos escuchando cuándo hablan.
- **Videoclips:** a elegir entre el vídeo y la carátula, sin cortar la canción. Van con la música y, en el móvil, con la carátula siguen con la pantalla apagada. Se reconocen por el nombre («Official Video», «Videoclip»…) o por estar en la carpeta de música; si no, se marcan en «Más».
- **Listas de música,** al azar, repetir y todas las canciones al mismo volumen.
- **Se apaga solo** en un rato o al acabar el episodio.
- **Frases:** todos los subtítulos a un lado. Busca una y salta a ella, repítela o para tras cada una.
- **Voces claras y modo noche:** sube los diálogos, o baja lo fuerte para no despertar a nadie.
- **En la tele:** Chromecast o cualquier tele con Google Cast de tu wifi. El aparato hace de mando y, si la tele no entiende el vídeo, se le convierte por el camino.
- **Mini:** una ventana pequeña encima de todo, en el ordenador y en el móvil.

## Con las demás apps

| App | Qué hace | Ordenador | Android |
|---|---|---|---|
| Atomic Download | Pegas un enlace y lo baja; lo bajado sale en la biblioteca | sí | sí |
| Atomic Sub | Subtitula lo que ves, y los subtítulos aparecen solos al acabar | sí | no existe |
| Atomic Convert | Le pasa el vídeo para cambiarlo de formato | sí | sí |
| Atomic Send | Le pasa el vídeo para mandarlo a otro aparato | con Ctrl+V | sí |
| Atomic Elo | Tus partidas grabadas, con el campeón, el resultado y tus fallos en la barra | sí | no existe |
| Atomic Log | Dice si la tienes apuntada, y al acabar te lleva a apuntarla con el título copiado | sí | solo lo segundo |
| Atomic French | La abre desde el vídeo. Para practicar: subtítulos en francés y en español a la vez | sí | sí |

Los datos de Elo y Log solo se leen, nunca se tocan. Si no tienes alguna app, lo demás funciona igual.

## Teclas

Espacio pausa / flechas saltan 10 segundos y cambian el volumen / F pantalla completa / I mini / S subtítulos / M silencio / N siguiente / P anterior, en la música / L frases / R otra vez la frase / A y D frase anterior y siguiente / `<` `>` velocidad / Esc atrás.
En el móvil: un toque enseña los mandos, dos a un lado saltan 10 segundos y dos en el centro pausan. Desliza de lado para avanzar, arriba y abajo a la izquierda para el brillo y a la derecha para el volumen. Pellizca para llenar la pantalla. «Bloquear» no deja que un roce haga nada.

## Límites

- La tele tiene que estar en la misma wifi, y el ordenador o el móvil encendido: el vídeo sale de ahí. En Windows, el cortafuegos pregunta la primera vez.
- En la tele, al saltar en un vídeo que se va convirtiendo se empieza unos segundos antes. Las voces claras, el modo noche y el mismo volumen no llegan allí.
- Desde Android a la tele, la imagen va como esté: si es HEVC y la tele no lo entiende, mejor desde el ordenador.
- La intro sola necesita dos episodios de la serie, y que empiece dentro de los diez primeros minutos.
- Cuadrar subtítulos llega hasta un minuto de más o de menos. Si no lo ve claro, no los toca.
- Los subtítulos que son dibujos (los de DVD y Blu-ray) no se ven.
- En Android los subtítulos sueltos hay que cargarlos a mano la primera vez: el sistema no deja mirar qué hay al lado del vídeo.
- En Android, la lista de frases de un vídeo grande tarda unos segundos la primera vez: hay que leerlo entero.
- En Android, algunos formatos viejos (wmv) no van. Pásalos por Atomic Convert.

## Ordenador

Necesitas Node.js 22 o más nuevo. En Mac y Linux, también ffmpeg.

    npm install
    npm start

`npm run dist` hace el instalador de Windows en `salida/`.

## Android

Android 10 o más nuevo. Solo usa la red para mirar si hay versión nueva y para mandar a la tele.

    npm install && npm run build
    cd android && ./gradlew assembleRelease

Para firmar siempre con la misma clave, crea `android/firma.properties` con `archivo`, `alias` y `clave`. No subas nunca ese archivo ni el `.jks`.

## Versiones automáticas

Con cada cambio en `main`, GitHub Actions (`.github/workflows/versiones.yml`) compila las dos apps, las prueba (la de Windows instalada de verdad,
con una versión nueva de mentira; la de Android en un emulador) y publica en **Releases**. Si algo falla, no publica.
El APK solo se publica si existe el secreto `FIRMA`: el zip con `firma.properties` y el `.jks`, en base64, igual que en las otras apps.

La de Windows busca al abrirse y cada 6 horas, baja la nueva por detrás, comprueba su SHA-256 y la instala al cerrarla. Lo que pasa queda en `%APPDATA%\Atomic Player\registro.txt`.
La de Android avisa y abre la descarga. Las dos solo si el repositorio es público.

## Por dentro

- `ui/`: la interfaz. `ui/cine.ts` es quien pone la imagen (un `<video>` en el ordenador, ExoPlayer en Android) y `ui/puente.ts` lo que se le pide al aparato.
- `logica/`: nombres, subtítulos y qué hay que convertir. `src/`: el ordenador. `src/actualizar.ts`: las versiones nuevas.
- La tele: `logica/tele.ts` es el protocolo de Chromecast, `ui/tele.ts` la hace de reproductor, y `src/tele.ts` o `Tele.kt` ponen la conexión y le sirven el vídeo. `Envasa.kt` hace en Android lo que ffmpeg en el ordenador.
- `ui/novedades.ts`: lo que se cuenta una vez tras actualizar.
- `npm test` hace unos vídeos con ffmpeg, abre la app y la usa entera.

## Créditos

FFmpeg (GPL), [Media3 ExoPlayer](https://github.com/androidx/media) (Apache 2.0), [NextLib](https://github.com/anilbeesetti/nextlib) (GPL-3.0) por el ffmpeg de Android, y la fuente JetBrains Mono (OFL).

## Licencia

[GPL-3.0](LICENSE): puedes usarla, cambiarla y compartirla. Si repartes una versión tuya, comparte también su código con esta misma licencia.
Lo hecho por otros conserva la suya.

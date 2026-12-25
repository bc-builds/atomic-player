// En un emulador con la app de pruebas ya instalada: le mete vídeos, los pone, los mueve y mira que se vean de verdad. FOTOS=carpeta guarda capturas
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _android } from 'playwright-core';
import { episodio } from './casa.mjs';
import { chromecast } from './chromecast.mjs';

const APP = 'app.atomicplayer', M = mkdtempSync(join(tmpdir(), 'android-')), sh = (...a) => execFileSync(a[0], a.slice(1), { encoding: 'utf8' }), adb = (...a) => sh('adb', ...a);
const captura = () => execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 5e7 });
const foto = n => { if (process.env.FOTOS) writeFileSync(join(process.env.FOTOS, `movil-${n}.png`), captura()); };
/** El color de en medio de la pantalla */
const color = (alto = .5) => { writeFileSync(join(M, 'c.png'), captura()); return [...execFileSync('ffmpeg', ['-v', 'error', '-i', join(M, 'c.png'), '-vf', `crop=8:8:(iw-8)/2:(ih-8)*${alto},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])]; };

/** El emulador va justo y a veces se cuelga su propio lanzador, con un cartel encima de todo. Se quita, salvo que la colgada sea esta app */
const despejar = () => {
  const cual = /Application Not Responding: ([\w.]+)/.exec(adb('shell', 'dumpsys window windows'))?.[1];
  if (!cual) return false;
  assert.notEqual(cual, APP, 'la app se ha colgado');
  console.log('cartel del emulador, fuera:', cual);
  adb('shell', `am force-stop ${cual}`);
  return true;
};

// ---- las muestras: el color cambia cada 20 segundos, para saber por dónde va la imagen ----
const srt = (...f) => f.map(([a, b, t], i) => `${i + 1}\n00:00:${String(a).padStart(2, '0')},000 --> 00:00:${String(b).padStart(2, '0')},000\n${t}\n`).join('\n');
const cada2 = f => srt(...Array.from({ length: 29 }, (_, i) => [i * 2, i * 2 + 2, f(i * 2)]));   // frases cortas, como las de verdad
writeFileSync(join(M, 'es.srt'), cada2(s => s < 20 ? 'Hola, qué tal' : 'Ya son veinte'));
writeFileSync(join(M, 'fr.srt'), cada2(() => 'Bonjour'));
const tramo = c => ['-f', 'lavfi', '-i', `color=${c}:s=320x180:r=12:d=20`], pista = f => ['-f', 'lavfi', '-i', `sine=${f}:d=60`];
const h264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '24'];
for (const n of [1, 2]) sh('ffmpeg', '-v', 'error', ...tramo('red'), ...tramo('lime'), ...tramo('blue'), ...pista(440), ...pista(880), '-i', join(M, 'es.srt'), '-i', join(M, 'fr.srt'), '-filter_complex', '[0][1][2]concat=n=3[v]',
  '-map', '[v]', '-map', '3', '-map', '4', '-map', '5', '-map', '6', ...h264, '-c:a', 'ac3', '-c:s', 'srt', '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=jpn', '-metadata:s:s:0', 'language=spa', '-metadata:s:s:1', 'language=fra', join(M, `La.Serie.S01E0${n}.mkv`));
sh('ffmpeg', '-v', 'error', ...tramo('blue'), ...pista(440), '-shortest', ...h264, '-c:a', 'aac', join(M, 'bajado.mp4'));
sh('ffmpeg', '-v', 'error', ...tramo('red'), ...tramo('lime'), ...tramo('blue'), ...pista(440), '-filter_complex', '[0][1][2]concat=n=3[v]', '-map', '[v]', '-map', '3', ...h264, '-c:a', 'aac', join(M, 'Grupo - Tema (Official Video).mp4'));
for (const [n, hz] of [['1 - Uno', 440], ['2 - Dos', 880]]) sh('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', `sine=${hz}:d=30`, '-af', `volume=${hz === 440 ? 6 : .5}`, '-c:a', 'mp3', join(M, n + '.mp3'));
// dos episodios con otra sintonía, cada uno en su sitio
for (const [n, antes] of [[1, 6], [2, 17]]) sh('ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=320x180:r=12:d=70', ...episodio(n, antes, 70), '-map', '0:v', '-map', '[a]', '-t', '70', ...h264, '-c:a', 'aac', join(M, `Otra.S01E0${n}.mkv`));
writeFileSync(join(M, 'rota.mp4'), 'esto no es un video');

// hace de GitHub: la más nueva solo trae el instalador de Windows, así que toca la otra
const github = createServer((q, s) => s.end(q.url.startsWith(`/repos/${process.env.GITHUB_REPOSITORY ?? 'bc-builds/atomic-player'}/releases?`) ? JSON.stringify([
  { tag_name: 'v0.99.0', assets: [{ name: 'Atomic-Player-Instalador-0.99.0.exe', browser_download_url: 'https://github.com/x.exe' }] },
  ...['0.9.9', '0.9.10'].map(v => ({ tag_name: 'v' + v, assets: ['arm64-v8a', 'x86_64'].map(a => ({ name: `Atomic-Player-${v}-${a}.apk`, browser_download_url: `https://github.com/bc-builds/${v}-${a}.apk` })) })),
]) : '[]')).listen(8124);

// ---- recién instalada y sin permiso ----
adb('shell', `pm clear ${APP}`);
adb('shell', 'settings put global hide_error_dialogs 1; settings put secure immersive_mode_confirmations confirmed');   // que no salga nada del propio emulador por medio
for (const [f, d] of [['La.Serie.S01E01.mkv', 'Movies/Pelis'], ['La.Serie.S01E02.mkv', 'Movies/Pelis'], ['Otra.S01E01.mkv', 'Movies/Pelis'], ['Otra.S01E02.mkv', 'Movies/Pelis'], ['bajado.mp4', 'Download/Atomic Download'], ['rota.mp4', 'Movies/Pelis'], ['Grupo - Tema (Official Video).mp4', 'Movies/Clips'], ['1 - Uno.mp3', 'Music/Disco'], ['2 - Dos.mp3', 'Music/Disco']]) { adb('shell', `mkdir -p "/sdcard/${d}"`); adb('push', join(M, f), `/sdcard/${d}/${f}`); }
try { adb('shell', 'pm disable-user --user 0 com.google.android.apps.nexuslauncher'); } catch { /* otro emulador, otro lanzador */ }   // se cuelga y su cartel lo tapa todo
adb('shell', 'content call --uri content://media --method scan_volume --arg external_primary');
let p, vista;
const fotos = () => { for (const l of adb('logcat', '-d', '-s', 'AtomicPlayer').split('\n').filter(l => l.includes('foto del'))) console.log(l); };
process.on('uncaughtExceptionMonitor', () => {
  fotos();
  foto('fallo');
  writeFileSync(join(M, 'f.png'), captura());   // también en el registro, en pequeño
  console.log('captura:', execFileSync('ffmpeg', ['-v', 'error', '-i', join(M, 'f.png'), '-vf', 'scale=300:-2', '-q:v', '8', '-f', 'mjpeg', '-']).toString('base64'));
});
const [movil] = await _android.devices();
// los de Playwright para mirar si algo se ve no van en un WebView viejo
const espera = (f, x, q = p) => q.waitForFunction(f, x, { polling: 300 }), hay = (s, q = p) => espera(s => document.querySelector(s)?.getClientRects().length, s, q), texto = s => p.evaluate(s => document.querySelector(s).textContent, s);
const abrir = async () => { adb('shell', `am start -W -n ${APP}/.MainActivity`); vista = await movil.webView({ pkg: APP }, { timeout: 120000 }); const p = await vista.page(); p.on('console', m => { if (m.type() === 'error') console.log('consola:', m.text().slice(0, 300)); }); p.setDefaultTimeout(process.env.LENTO ? 180000 : 40000); await hay('body[data-listo]', p); return p; };
p = await abrir();
const bien = t => console.log('ok:', t);
// un toque de los de JS: con la app dibujando un vídeo por software, los de Playwright esperan de más
const pulsa = s => p.evaluate(s => document.querySelector(s).click(), s), dice = (s, t) => espera(([s, t]) => document.querySelector(s)?.textContent.includes(t), [s, t]);
console.log('WebView', await p.evaluate(() => navigator.userAgent.match(/Chrome\/\d+/)[0]));
await hay('#permiso:not([hidden])');
assert.equal(await p.evaluate(() => !document.querySelector('#nuevo').hidden), false);
foto('sin-permiso');
bien('sin permiso lo pide, y recién instalada no cuenta novedades');
adb('shell', `pm grant ${APP} android.permission.${Number(adb('shell', 'getprop ro.build.version.sdk')) >= 33 ? 'READ_MEDIA_VIDEO' : 'READ_EXTERNAL_STORAGE'}`);
if (Number(adb('shell', 'getprop ro.build.version.sdk')) >= 33) adb('shell', `pm grant ${APP} android.permission.READ_MEDIA_AUDIO`);
await pulsa('#permiso button');
await espera(() => document.querySelectorAll('#biblioteca .casilla').length === 6);
const origenes = await texto('#origenes');
assert.match(origenes, /Todo 9/); assert.match(origenes, /Canciones 3/); assert.match(origenes, /Download 1/);
await hay('#biblioteca .casilla.confoto');
await p.evaluate(() => document.querySelector('#biblioteca').scrollIntoView()); foto('biblioteca');
bien('la biblioteca, con fotos y lo de Atomic Download aparte');
await dice('#novedad p', 'Hay versión nueva: 0.9.10');
bien('avisa de la versión nueva que trae APK, no de la de Windows');
assert.equal(await p.evaluate(() => fetch('https://github.com/').then(r => r.status, () => 'sin red')), 'sin red');

// ---- un mkv con AC3 y todo dentro ----
const casilla = t => p.evaluate(t => [...document.querySelectorAll('#biblioteca .dale')].find(b => b.innerText.includes(t)).click(), t);
const hora = () => p.evaluate(() => Number(document.querySelector('#barra').value)), hasta = t => espera(t => Number(document.querySelector('#barra').value) >= t, t);
const mover = t => p.evaluate(t => { const b = document.querySelector('#barra'); b.value = t; b.dispatchEvent(new Event('input')); b.dispatchEvent(new Event('change')); }, t);
const va = async (t, [r, g, b], que) => { let c; const visto = []; for (let i = 0; i < (process.env.LENTO ? 80 : 20); i++) { if (despejar()) { await mover(t); await p.waitForTimeout(1500); } c = color(); visto.push(`${(await hora()).toFixed(1)}s ${c}`); if ([r, g, b].every((x, k) => x ? c[k] > 150 : c[k] < 90)) return bien(`${que}: ${c} (${visto.length} miradas, por el ${visto.at(-1).split(' ')[0]})`); await p.waitForTimeout(500); } console.log(adb('logcat', '-d', '-t', '400').split('\n').filter(l => /codec|exoplayer|AtomicPlayer|Surface|c2\.|goldfish/i.test(l)).slice(-60).join('\n')); assert.fail(`${que}: ${visto.join(' | ')}`); };
await casilla('La Serie');
await dice('#serie h3', 'La Serie');
despejar();
adb('shell', 'input keyevent BACK');
await espera(() => document.querySelector('#serie').hidden);
bien('la serie se abre, y atrás la cierra');
await casilla('La Serie');
await casilla('T1 E1');
await hasta(1);
await dice('#letra1', 'Hola, qué tal');   // hablan en inglés: los pone en español sin preguntar
await va(1, [1, 0, 0], 'se ve la imagen por detrás de la página');
foto('viendo');
await pulsa('[data-menu=audio]');
assert.match(await texto('#menu'), /Inglés[^]*Japonés/);
await p.evaluate(() => document.querySelectorAll('#menu input')[1].click());
await pulsa('[data-menu=subs]');
assert.match(await texto('#menu'), /Español[^]*Francés/);
foto('menu');
await p.evaluate(() => document.querySelectorAll('#menu input[name=sub]')[2].click());
await dice('#letra1', 'Bonjour');
bien('cambia de audio y de subtítulos');
await pulsa('[data-menu=subs]');   // abierto llega hasta el centro, que es donde se mira la imagen
await mover(45);
await hasta(45.5);
await va(45, [0, 0, 1], 'salta a otro sitio y la imagen es la de ese segundo');
for (const [t, c] of [[5, [1, 0, 0]], [25, [0, 1, 0]], [45, [0, 0, 1]], [5, [1, 0, 0]], [45, [0, 0, 1]]]) { await mover(t); await va(t, c, 'y otra vez, al ' + t); }
await p.evaluate(() => { const b = document.querySelector('#barra'); b.value = 5; b.dispatchEvent(new Event('input')); });
await espera(() => { const i = document.querySelector('#punta img'); return !i.hidden && i.complete && i.naturalWidth > 0; });
const previa = await p.evaluate(() => { const c = document.createElement('canvas'), x = c.getContext('2d'); x.drawImage(document.querySelector('#punta img'), 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); });
assert.ok(previa[0] > 180 && previa[1] < 70 && previa[2] < 70, 'la foto de la barra: ' + previa);
bien('la barra enseña la imagen de ese momento');
await va(48, [0, 0, 1], 'y mientras, el vídeo sigue');
await mover(25); await va(25, [0, 1, 0], 'y al soltar salta sin atascarse');
assert.equal(await texto('#cabeza h2').then(t => t.includes('T1 E1')), true, 'se ha pasado de episodio');
await mover(45); await va(45, [0, 0, 1], 'y vuelve');
await pulsa('#dale');
await espera(() => document.querySelector('#dale').dataset.parado === 'true');
const parado = await hora(); await p.waitForTimeout(1500); assert.ok(Math.abs(await hora() - parado) < .3);
bien('la pausa para');
fotos();
despejar();
await pulsa('[data-menu=subs]');
adb('shell', 'input keyevent BACK');   // primero cierra el menú; después, el vídeo
await espera(() => document.querySelector('#menu').hidden && !document.querySelector('#cine').hidden);
adb('shell', 'input keyevent BACK');
await hay('#seguir .casilla');
bien('atrás vuelve al inicio, con el vídeo en Seguir viendo');

// ---- cerrarla del todo y seguir ----
await p.waitForTimeout(1000);
const cerrada = new Promise(ok => vista.once('close', ok));   // si no, se conecta a la que se acaba de cerrar
adb('shell', `am force-stop ${APP}`);
await cerrada;
p = await abrir();
await p.evaluate(() => document.querySelector('#seguir .dale').click());
await hasta(44);
assert.ok(await hora() < 55);
bien('sigue donde ibas aunque se cierre a la fuerza');

// ---- las frases, el sonido y los gestos ----
await pulsa('[data-menu=subs]'); await p.evaluate(() => document.querySelectorAll('#menu input[name=sub]')[1].click()); await pulsa('[data-menu=subs]');
await pulsa('#verfrases');
await espera(() => document.querySelectorAll('.todas button').length === 29);   // las 29, y no solo las que ya han pasado
await p.waitForTimeout(800); foto('frases');
await p.evaluate(() => { const b = document.querySelector('#frases input'); b.value = 'VEINTE'; b.dispatchEvent(new Event('input')); });
assert.equal(await p.evaluate(() => document.querySelectorAll('.todas button:not([hidden])').length), 19);
await p.evaluate(() => document.querySelector('.todas button:not([hidden])').click());
await espera(() => { const t = Number(document.querySelector('#barra').value); return t >= 20 && t < 40; });
await dice('#letra1', 'Ya son veinte');
adb('shell', 'input keyevent BACK');
await espera(() => document.querySelector('#frases').hidden && !document.querySelector('#cine').hidden);
await va(20, [0, 1, 0], 'la lista de frases saca las de dentro del vídeo, busca y salta');
await pulsa('[data-menu=audio]'); await p.evaluate(() => document.querySelector('#menu input[value=noche]').click()); await pulsa('[data-menu=audio]');
for (let i = 0; !adb('logcat', '-d', '-s', 'AtomicPlayer').includes('suena con noche'); i++) { assert.ok(i < 40, 'el modo noche no llega al sonido'); await p.waitForTimeout(500); }
const conNoche = await hora(); await hasta(conNoche + 1);
bien('el modo noche pasa por el sonido y sigue sonando');
console.log(adb('logcat', '-d', '-s', 'AtomicPlayer').split('\n').filter(l => l.includes('frases en')).join('\n'));
await pulsa('#dale'); await espera(() => document.querySelector('#dale').dataset.parado === 'true');
await mover(20);
const [W, H] = adb('shell', 'wm size').match(/(\d+)x(\d+)\s*$/).slice(1).map(Number), desliza = (x, y, a, b) => adb('shell', `input swipe ${[x * W, y * H, a * W, b * H].map(Math.round).join(' ')} 700`);
despejar();
desliza(.3, .4, .6, .4);
await espera(() => { const t = Number(document.querySelector('#barra').value); return t > 41 && t < 53; });
await va(47, [0, 0, 1], 'deslizar de lado avanza');
const volumen = () => Number(/volume is (\d+)/.exec(adb('shell', 'cmd media_session volume --stream 3 --get'))[1]), habia = volumen();
desliza(.75, .5, .75, .3); await dice('#dicho', 'Volumen');
assert.ok(volumen() > habia, `volumen: ${habia} -> ${volumen()}`);
desliza(.25, .5, .25, .4); await dice('#dicho', 'Brillo');
assert.match(adb('shell', 'dumpsys window windows'), /sbrt=[01]?\.\d+/);
bien('a la derecha sube el volumen y a la izquierda el brillo');
assert.ok(color(.25)[2] < 90, 'entera deja franjas');
await p.evaluate(() => { const e = document.querySelector('#toque'), m = (que, id, x) => e.dispatchEvent(new PointerEvent(que, { pointerId: id, clientX: x, clientY: 250, bubbles: true })); m('pointerdown', 91, 140); m('pointerdown', 92, 180); m('pointermove', 91, 60); m('pointermove', 92, 260); m('pointerup', 91, 60); m('pointerup', 92, 260); });
for (let i = 0; color(.25)[2] < 150; i++) { assert.ok(i < 30, 'no llena: ' + color(.25)); await p.waitForTimeout(500); }
foto('llena');
bien('con dos dedos llena la pantalla');
await pulsa('#bloquear');
desliza(.6, .4, .3, .4);
adb('shell', 'input keyevent BACK');
await p.waitForTimeout(500); foto('bloqueado');
assert.ok(await hora() > 41); assert.ok(await p.evaluate(() => !document.querySelector('#cine').hidden && !document.querySelector('#bloqueo').hidden));
await p.evaluate(() => document.querySelector('#bloqueo button').click());
assert.ok(await p.evaluate(() => document.querySelector('#bloqueo').hidden));
await pulsa('#dale');
bien('bloqueado no hace caso ni a los dedos ni a atrás');
await p.evaluate(() => { const b = document.querySelector('#barra'); b.value = 58; b.dispatchEvent(new Event('change')); });
await dice('#fin h2', 'T1 E2');
await pulsa('#fin button');
await dice('#cabeza h2', 'T1 E2');
await hasta(1);
bien('al acabar pasa al siguiente');

// ---- la intro, sola ----
await pulsa('#volver');
await p.evaluate(() => { const s = document.querySelector('#serie'); if (!s.hidden) s.querySelector('button').click(); });
await casilla('Otra'); await casilla('T1 E1');
const saltos = async (de, a) => {
  const cual = `Otra.S01E0${de === 6 ? 1 : 2}`, suya = () => p.evaluate(n => Object.entries(JSON.parse(window.Nativo.leer('recuerdos') ?? '{}')).find(([k]) => k.startsWith(n))?.[1].intro, cual);
  let i; for (let n = 0; n < 80 && !(i = await suya()); n++) await p.waitForTimeout(500);   // primero que acabe de escuchar
  console.log('intro de', cual, JSON.stringify(i), 'con el vídeo por el', await hora());
  assert.ok(i && Math.abs(i.de - de) < 1.5 && Math.abs(i.a - a) < 1.5, 'la intro: ' + JSON.stringify(i));
  await mover(de + 3); await hay('#saltar'); await pulsa('#saltar'); await espera(([a]) => Math.abs(Number(document.querySelector('#barra').value) - a) < 3, [a]);
};
await saltos(6, 21);
await pulsa('#otro'); await dice('#cabeza h2', 'T1 E2');
await saltos(17, 32);
console.log(adb('logcat', '-d', '-s', 'AtomicPlayer').split('\n').filter(l => /oído/.test(l)).join('\n'));
bien('encuentra la intro sola en los dos episodios, aunque no esté en el mismo sitio');

// ---- apagarse solo ----
await pulsa('[data-menu=mas]'); await p.evaluate(() => document.querySelector('#menu input[value=fin]').click()); await pulsa('[data-menu=mas]');
assert.match(await texto('[data-menu=mas]'), /al acabar/);
await mover(68); await dice('#fin h2', 'Apagado');
bien('se apaga al acabar el episodio');
await pulsa('#volver');
await p.evaluate(() => { const s = document.querySelector('#serie'); if (!s.hidden) s.querySelector('button').click(); });
await casilla('La Serie'); await casilla('T1 E2'); await hasta(1);

// ---- la ventana pequeña ----
despejar();
await pulsa('#mini');
await hay('body.pequeno');
await p.waitForTimeout(1500); foto('pequeno');
assert.match(adb('shell', 'dumpsys activity activities'), /mWindowingMode=pinned|windowingMode=pinned|mode=pinned/i);
const enPequeno = await hora(); await hasta(enPequeno + 1);
bien('sigue en la ventana pequeña');

// ---- abierto desde otra app ----
const n = /_id=(\d+)/.exec(adb('shell', `content query --uri content://media/external/video/media --projection _id --where "_display_name='bajado.mp4'"`))[1];
adb('shell', `am start -W -n ${APP}/.MainActivity -a android.intent.action.VIEW -d content://media/external/video/media/${n} -t video/mp4`);
await dice('#cabeza h2', 'bajado');
await hasta(1);
await hay('body:not(.pequeno)');
bien('se abre desde otra app');
await pulsa('#volver');
await p.evaluate(() => { const s = document.querySelector('#serie'); if (!s.hidden) s.querySelector('button').click(); });
await casilla('rota');
await dice('#dicho', 'No puedo con este vídeo');
bien('uno roto lo dice');
await pulsa('#volver');

// ---- la música, con la pantalla apagada ----
await casilla('1 - Uno');
await hasta(1);
assert.equal(await texto('#portada p'), '1 - Uno');
await p.waitForTimeout(1000); foto('musica');
adb('shell', 'input keyevent SLEEP');
await p.waitForTimeout(6000);
assert.match(adb('shell', 'dumpsys power'), /mWakefulness=(Asleep|Dozing)/);
const dormido = await hora(); assert.ok(dormido > 5, 'dormido va por ' + dormido);
bien('un audio sigue sonando con la pantalla apagada');
await espera(() => Object.keys(JSON.parse(window.Nativo.leer('fuerzas') ?? '{}')).length === 2);
const fuerzas = await p.evaluate(() => JSON.parse(window.Nativo.leer('fuerzas'))), db = n => Object.entries(fuerzas).find(([k]) => k.startsWith(n))[1];
assert.ok(db('1 - Uno') < db('2 - Dos') - 5, JSON.stringify(fuerzas));
bien('mide las canciones para igualar el volumen: ' + JSON.stringify(fuerzas));
assert.match(adb('shell', `dumpsys activity services ${APP}`), /isForeground=true/);
await dice('#cabeza h2', '2 - Dos');   // sola, sin tocar nada
await hasta(6);
assert.match(adb('shell', `dumpsys activity services ${APP}`), /isForeground=true/);
bien('y al acabar pone la siguiente, aún apagada');
adb('shell', 'input keyevent WAKEUP'); adb('shell', 'wm dismiss-keyguard');
await pulsa('#volver');
await p.waitForTimeout(7000);
assert.doesNotMatch(adb('shell', `dumpsys activity services ${APP}`), /isForeground=true/);
bien('al cerrarla se quita el aviso');
// ---- una lista ----
await p.evaluate(() => [...document.querySelectorAll('#listas button')].find(b => b.textContent === 'Nueva lista').click());
for (const t of ['2 - Dos', '1 - Uno']) await casilla(t);
await p.evaluate(() => { document.querySelector('#elijo input').value = 'Para el bus'; document.querySelector('#elijo button').click(); });
await dice('#lista h3', 'Para el bus');
await p.evaluate(() => [...document.querySelectorAll('#lista button')].find(b => b.textContent === 'Poner').click());
await dice('#cabeza h2', '2 - Dos'); await hasta(1);
await pulsa('#otro'); await dice('#cabeza h2', '1 - Uno'); await hasta(1);
foto('cola');
adb('shell', 'input keyevent MEDIA_PREVIOUS'); await dice('#cabeza h2', '2 - Dos');
bien('una lista suena en su orden, y los cascos van a la anterior');
await pulsa('#volver');

// ---- un videoclip ----
await p.evaluate(() => [...document.querySelectorAll('#lista button')].find(b => b.textContent === '← Todo').click());
await casilla('Grupo - Tema'); await dice('#cabeza h2', 'Grupo - Tema'); await hasta(1);
await va(1, [1, 0, 0], 'el videoclip se ve');
await pulsa('#clip');
await espera(() => { const i = document.querySelector('#portada img'); return !document.querySelector('#portada').hidden && !i.hidden && i.naturalWidth > 0; });
const alPoner = await hora(); await hasta(alPoner + 2);
foto('caratula');
adb('shell', 'input keyevent SLEEP'); await p.waitForTimeout(5000);
assert.match(adb('shell', 'dumpsys power'), /mWakefulness=(Asleep|Dozing)/);
const sigueEn = await hora(); assert.ok(sigueEn > alPoner + 5, `de ${alPoner} a ${sigueEn}`);
assert.match(adb('shell', `dumpsys activity services ${APP}`), /isForeground=true/);
adb('shell', 'input keyevent WAKEUP'); adb('shell', 'wm dismiss-keyguard');
await pulsa('#clip');
await espera(() => document.querySelector('#portada').hidden);
await mover(25); await va(25, [0, 1, 0], 'con carátula sigue con la pantalla apagada, y luego vuelve la imagen');
const otraVez = await hora(); await hasta(otraVez + 1);
await pulsa('#volver');

// ---- la tele ----
const tv = await chromecast({ puerto: 8009, cambia: u => { const x = new URL(u); adb('forward', `tcp:${x.port}`, `tcp:${x.port}`); x.hostname = '127.0.0.1'; return x.href; } });
process.on('uncaughtExceptionMonitor', () => console.log('tele:', JSON.stringify({ ordenes: tv.ordenes, errores: tv.errores, cargas: tv.cargas.map(l => l.media.contentId.split('/').slice(-2).join('/') + ' ' + l.media.contentType) })));
const enTv = async (f, que) => { let v; for (let i = 0; i < 160; i++) { v = await tv.mira(); if (f(v)) return v; await p.waitForTimeout(250); } assert.fail(`${que}: ${JSON.stringify(v)}`); };
const pinta = async ([r, g, b], que) => { let c; for (let i = 0; i < 40; i++) { c = await tv.color(); if ([r, g, b].every((x, k) => x ? c[k] > 150 : c[k] < 90)) return; await p.waitForTimeout(250); } assert.fail(`${que}: ${c}`); };
await casilla('La Serie'); await casilla('T1 E2'); await hasta(.5); await mover(25); await hasta(25.3);
await pulsa('#tele');
await espera(() => [...document.querySelectorAll('#menu button')].some(b => b.textContent === 'De mentira'));
await p.evaluate(() => [...document.querySelectorAll('#menu button')].find(b => b.textContent === 'De mentira').click());
let v = await enTv(v => v.t > 1 && !v.parado && v.sonido > 0, 'el mkv');
assert.equal(v.ancho, 320);
await pinta([0, 1, 0], 'verde entre el 20 y el 40');
await enTv(v => v.letra.join().includes('Ya son veinte'), 'subtítulos');
foto('tele');
await mover(43); await enTv(v => v.t > 1 && !v.parado && tv.cargas.length > 1, 'saltar');
await pinta([0, 0, 1], 'azul desde el 40');
const va43 = await hora(); assert.ok(va43 >= 41 && va43 < 50, `va por ${va43}`);
bien(`un mkv con AC3 se ve en la tele, con sonido, subtítulos y saltando: ${JSON.stringify(v)}`);
adb('shell', 'input keyevent MEDIA_PAUSE'); await enTv(v => v.parado, 'pausa desde los cascos');
adb('shell', 'input keyevent MEDIA_PLAY'); await enTv(v => !v.parado, 'y sigue');
const antesVol = tv.volumen;
adb('shell', 'input keyevent VOLUME_UP'); for (let i = 0; i < 40 && tv.volumen <= antesVol; i++) await p.waitForTimeout(100);
assert.ok(tv.volumen > antesVol, `volumen ${tv.volumen}`);
bien('los botones del móvil mandan en la tele');
await pulsa('#volver');
await p.evaluate(() => { const s = document.querySelector('#serie'); if (!s.hidden) s.querySelector('button').click(); });
await casilla('1 - Uno');
await enTv(v => v.t > 1 && !v.parado && /audio.mpeg/.test(tv.cargas.at(-1).media.contentType), 'la canción');
adb('shell', 'input keyevent SLEEP');
await mover(28.5);
await enTv(v => v.t > 1 && v.t < 20 && !v.parado, 'la siguiente');
assert.match(adb('shell', 'dumpsys activity services app.atomicplayer'), /isForeground=true/);
adb('shell', 'input keyevent WAKEUP'); adb('shell', 'wm dismiss-keyguard');
await dice('#cabeza h2', '2 - Dos');
bien('la música en la tele, y con la pantalla apagada pasa a la siguiente');
await pulsa('#volver'); await casilla('bajado'); await enTv(v => v.ancho === 320 && v.t > 1, 'un mp4');
assert.match(tv.cargas.at(-1).media.contentId, /\/tal\//);
await pulsa('#tele'); await p.evaluate(() => [...document.querySelectorAll('#menu button')].find(b => b.textContent === 'Volver a verlo aquí').click());
await espera(() => !document.querySelector('.entele') && Number(document.querySelector('#barra').value) > 1.5);
await va(3, [0, 0, 1], 'y se vuelve a ver en el móvil');
for (let i = 0; i < 50 && tv.abierta; i++) await p.waitForTimeout(100);
assert.equal(tv.abierta, false);
assert.deepEqual(tv.errores.filter(e => e !== 'FINISHED'), []);
await tv.cerrar();
await movil.close();
github.close();
console.log('TODO BIEN');

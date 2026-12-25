import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agrupar, esAudio, esClip, hora, idiomaDeSub, leerNombre, nombreDe, siguiente } from '../dist/logica/nombres.mjs';
import { aVtt, Desempaqueta, empaquetar } from '../dist/logica/tele.mjs';
import { barajar, disco, paso } from '../dist/logica/cola.mjs';
import { aLetras, comun, cuadrar, deLetras, encontrar, huella, igualar, PULSO, voz } from '../dist/logica/oido.mjs';
import { aTexto, enEl, leerSubs, ultima } from '../dist/logica/subtitulos.mjs';
import { leerFfmpeg } from '../dist/logica/mirar.mjs';

test('entiende los nombres de los archivos', () => {
  const casos = {
    'Breaking.Bad.S02E05.1080p.WEB-DL.x264-GRP.mkv': ['Breaking Bad', 2, 5], 'La Serie 1x07 - El final.mp4': ['La Serie', 1, 7], 'Dark - Temporada 3 Capitulo 2.mkv': ['Dark', 3, 2],
    'The Matrix (1999) [1080p].mp4': ['The Matrix', , , 1999], 'Dune.2021.2160p.HDR.mkv': ['Dune', , , 2021], 'Blade Runner 2049.mkv': ['Blade Runner 2049'], '1917.mkv': ['1917'],
    '2012 (2009).mkv': ['2012', , , 2009], 'video de 1920x1080.mp4': ['video de 1920x1080'], 'Dr. Strange.mkv': ['Dr. Strange'], '[Grupo] Anime S01E12 [720p].mkv': ['Anime', 1, 12], 'VID_20250101_120000.mp4': ['VID 20250101 120000'],
  };
  for (const [n, [titulo, temporada, episodio, anio]] of Object.entries(casos)) {
    const r = leerNombre(n);
    assert.deepEqual([r.titulo, r.temporada, r.episodio, r.anio], [titulo, temporada, episodio, anio], n);
  }
  assert.equal(nombreDe({ nombre: 'Dark.S01E02.mkv' }), 'Dark / T1 E2');
});
test('el siguiente es el que toca, no otro', () => {
  const v = ['Dark.S01E01.mkv', 'dark 1x02.mp4', 'Dark.S01E04.mkv', 'Dark.S02E01.mkv', 'Otra.S01E02.mkv'].map((nombre, i) => ({ id: String(i), nombre }));
  assert.equal(siguiente(v[0], v).id, '1');
  assert.equal(siguiente(v[1], v), null);   // falta el 3
  assert.equal(siguiente(v[2], v).id, '3');   // cambia de temporada
  assert.equal(siguiente({ id: 'x', nombre: 'Peli.mkv' }, v), null);
});
test('las series van juntas y en orden', () => {
  const v = ['Dark.S01E10.mkv', 'Peli.mkv', 'dark 1x02.mp4', 'Suelta.S01E01.mkv', 'Dark.S02E01.mkv'].map((nombre, i) => ({ id: String(i), nombre }));
  v.push({ id: 'elo', nombre: 'Jinx S01E01.mp4', titulo: 'Jinx / victoria' });
  assert.deepEqual(agrupar(v).map(x => x.videos ? [x.titulo, ...x.videos.map(y => y.id)] : x.id), [['Dark', '2', '0', '4'], '1', '3', 'elo']);   // una suelta no hace grupo
});
test('los audios: su nombre tal cual y el siguiente de su carpeta', () => {
  const v = ['10 - Fin (2001).mp3', '2 - Media.flac', '1 - S01E01 Intro.mp3', 'Peli.mkv'].map((nombre, i) => ({ id: String(i), nombre, carpeta: 'Disco', origen: 'musica' }));
  v.push({ id: 'otra', nombre: '3 - Otra.mp3', carpeta: 'Otro', origen: 'musica' });
  assert.equal(nombreDe(v[0]), '10 - Fin (2001)');
  assert.deepEqual([v[2], v[1], v[0]].map(x => paso(disco(x, v), x, 1, false)?.id), ['1', '0', undefined]);
  assert.equal(paso(disco(v[0], v), v[0], 1, true).id, v[2].id);   // repitiendo, tras la última la primera
  assert.equal(paso(disco(v[1], v), v[1], -1, false).id, v[2].id);
  const b = barajar(disco(v[0], v), v[1]);
  assert.equal(b[0].id, v[1].id); assert.deepEqual(b.map(x => x.id).sort(), disco(v[0], v).map(x => x.id).sort());
  assert.equal(agrupar(v).length, 5);   // un audio nunca es una serie
});
test('subtítulos de cada vídeo', () => {
  assert.equal(idiomaDeSub('Peli.mkv', 'Peli.es.srt'), 'es');
  assert.equal(idiomaDeSub('Peli.mkv', 'peli.spa.forced.ass'), 'es');
  assert.equal(idiomaDeSub('Peli.mkv', 'Peli.srt'), '');
  assert.equal(idiomaDeSub('Peli.mkv', 'Peli 2.es.srt'), null);
  assert.equal(idiomaDeSub('Peli.mkv', 'Peli.es.txt'), null);
});
test('lee srt, vtt y ass', () => {
  const srt = leerSubs('\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hola</i> &amp; adiós\r\nDos\r\n\r\n2\r\n01:00:00,000 --> 01:00:01,000\r\nTarde\r\n');
  assert.deepEqual(srt, [{ de: 1.5, a: 3, texto: 'Hola & adiós\nDos' }, { de: 3600, a: 3601, texto: 'Tarde' }]);
  assert.deepEqual(leerSubs('WEBVTT\n\n00:01.000 --> 00:02.000 line:0\n<v Ana>Hola</v>\n'), [{ de: 1, a: 2, texto: 'Hola' }]);
  const ass = leerSubs('[Script Info]\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:01.00,0:00:02.50,D,,0,0,0,,{\\an8}Hola, Ana\\NAdiós\nDialogue: 0,0:00:01.00,0:00:02.50,D,,0,0,0,,{\\p1}m 0 0 l 1 1');
  assert.deepEqual(ass, [{ de: 1, a: 2.5, texto: 'Hola, Ana\nAdiós' }]);
  assert.equal(leerSubs('1\n00:00:01,000 --> 00:00:02,000\nUna\n2\n00:00:02,000 --> 00:00:03,000\nDos').map(x => x.texto).join(), 'Una,Dos');
  assert.equal(enEl(srt, 2), 'Hola & adiós\nDos');
  assert.equal(enEl(srt, 3), '');
  assert.equal(aTexto(new Uint8Array([0x61, 0xf1, 0x6f])), 'año');
});
test('decide si hay que convertir', () => {
  const s = (caja, v, a) => `Input #0, ${caja}, from 'x':\n  Duration: 01:02:03.50, start: 0\n  Stream #0:0: Video: ${v}, 1920x1080\n  Stream #0:1[0x2](spa): Audio: ${a}, 48000 Hz (default)\n    Metadata:\n      title           : Bueno\n  Stream #0:2(eng): Audio: aac (LC)\n  Stream #0:3(eng): Subtitle: hdmv_pgs_subtitle\n  Stream #0:4(fre): Subtitle: subrip\n`;
  const x = leerFfmpeg(s('matroska,webm', 'h264 (High), yuv420p(tv, bt709)', 'ac3'));
  assert.equal(x.dur, 3723.5);
  assert.deepEqual([x.directo, x.copia], [false, true]);
  assert.deepEqual(x.audios[0], { n: 0, idioma: 'es', titulo: 'Bueno', codec: 'ac3' });
  assert.deepEqual(x.subs, [{ id: 'dentro:1', idioma: 'fr', nombre: 'Francés' }]);   // los de imagen no se pueden leer, pero cuentan
  assert.equal(leerFfmpeg(s('mov,mp4,m4a,3gp,3g2,mj2', 'h264 (High) (avc1 / 0x31637661), yuv420p(progressive)', 'aac (LC)')).directo, true);
  assert.deepEqual((y => [y.directo, y.copia])(leerFfmpeg(s('matroska,webm', 'h264 (High 10), yuv420p10le(progressive)', 'aac'))), [false, false]);
  assert.equal(leerFfmpeg(s('avi', 'mpeg4 (Simple Profile), yuv420p', 'mp3')).directo, false);
});
test('la última frase que ha empezado', () => { const l = [{ de: 1, a: 2 }, { de: 3, a: 9 }, { de: 5, a: 6 }]; assert.deepEqual([0, 1, 2.5, 4, 7].map(t => ultima(l, t)), [-1, 0, 0, 1, 2]); });
test('horas', () => { assert.equal(hora(65), '1:05'); assert.equal(hora(3725.9), '1:02:05'); assert.equal(hora(NaN), '0:00'); });

// ---- los videoclips ----
test('reconoce un videoclip y le deja el nombre limpio', () => {
  const v = (nombre, carpeta = 'Atomic Download', origen = 'download') => ({ id: nombre, nombre, bytes: 1, fecha: 1, carpeta, origen });
  for (const [n, limpio] of [['Artista - Canción (Official Video).mp4', 'Artista - Canción'], ['Artista - Canción [Official Music Video] 1080p.mkv', 'Artista - Canción'], ['Artista - Canción (Videoclip Oficial).mp4', 'Artista - Canción'], ['Artista - Canción (Video Oficial).mp4', 'Artista - Canción'],
    ['Artista - Canción (Lyric Video).webm', 'Artista - Canción'], ['Artista - Canción (Official HD Video) [abc123].mp4', 'Artista - Canción'], ['Artista - Canción [MV].mp4', 'Artista - Canción'], ['Artista - Canción (Official Visualizer).mp4', 'Artista - Canción']]) { assert.ok(esClip(v(n)), n); assert.equal(nombreDe(v(n)), limpio); }
  for (const n of ['Peli (2019).mkv', 'La.Serie.S01E02.mkv', 'Peli - Official Trailer.mp4', 'Canción.mp3', 'videollamada.mp4', 'MVP de la final.mp4']) assert.ok(!esClip(v(n)), n);
  assert.ok(esClip(v('directo.mp4', 'Un disco', 'musica'))); assert.ok(esClip(v('directo.mp4', 'Música')));
  const l = [v('2 - b (Official Video).mp4', 'D'), v('1 - a.mp3', 'D'), v('peli.mkv', 'D')];
  assert.deepEqual(disco(l[1], l, x => esClip(x) || esAudio(x)).map(x => x.id), [l[1].id, l[0].id]);
});
test('la carátula que trae un vídeo', () => {
  const x = pic => leerFfmpeg(`Input #0, mov,mp4, from 'x':\n  Duration: 00:01:00.00\n  Stream #0:0: Video: h264 (High), yuv420p, 1920x1080\n  Stream #0:1: Audio: aac, stereo\n  Stream #0:2: Video: mjpeg (Baseline), yuvj420p(pc), ${pic} [SAR 1:1], 90k tbr (attached pic)\n`).caratula;
  assert.equal(x('1280x720'), 1); assert.equal(x('600x900'), -1);
});

// ---- la tele ----
test('los mensajes de la tele van y vuelven, aunque lleguen a trozos', () => {
  const m = { ns: 'urn:x', de: 'sender-0', para: 'receiver-0', texto: 'ñ'.repeat(9000) }, b = Buffer.concat([empaquetar(m), empaquetar({ ...m, texto: '{}' })]), d = new Desempaqueta(), salen = [];
  for (let i = 0; i < b.length; i += 777) salen.push(...d.meter(b.subarray(i, i + 777)));
  assert.deepEqual(salen, [m, { ...m, texto: '{}' }]);
});
test('los subtítulos para la tele: cuadrados, desde donde empieza y sin romper nada', () => {
  const v = aVtt([{ de: 1, a: 2, texto: 'antes' }, { de: 9, a: 12, texto: 'a <b> & c' }], [{ de: 3700, a: 3701.5, texto: 'arriba' }], 1, 1, 11);
  assert.equal(v, 'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\na &lt;b&gt; &amp; c\n\n01:01:30.000 --> 01:01:31.500 line:0\narriba\n');
});
test('qué se traga una tele tal cual', () => {
  const x = (caja, v, a) => leerFfmpeg(`Input #0, ${caja}, from 'x':\n  Duration: 00:01:00.00\n${v ? `  Stream #0:0: Video: ${v}\n` : ''}  Stream #0:1: Audio: ${a}\n`).tele, mp4 = 'mov,mp4,m4a,3gp,3g2,mj2', mkv = 'matroska,webm';
  assert.equal(x(mp4, 'h264 (High), yuv420p(progressive), 1920x1080', 'aac (LC), 48000 Hz, stereo, fltp'), 'video/mp4');
  assert.equal(x(mp4, 'h264 (High), yuv420p(progressive), 1920x1080', 'aac (LC), 48000 Hz, 5.1, fltp'), '');
  assert.equal(x(mkv, 'h264 (High), yuv420p(progressive), 1920x1080', 'aac (LC), 48000 Hz, stereo, fltp'), '');
  assert.equal(x(mp4, 'hevc (Main 10), yuv420p10le(tv), 3840x2160', 'aac (LC), 48000 Hz, stereo, fltp'), '');
  assert.equal(x('mp3', '', 'mp3, 44100 Hz, stereo, fltp'), 'audio/mpeg');
  assert.equal(x('asf', '', 'wmav2, 44100 Hz, stereo, fltp'), '');
});

// ---- lo que se saca de escuchar ----
const azar = n => () => (n = Math.imul(n ^ n >>> 15, 2246822519) + 0x9e3779b9 | 0, (n >>> 0) / 2 ** 32);
async function* da(x) { for (let i = 0; i < x.length; i += 5001) yield x.subarray(i, i + 5001); }
/** Ruido que va cambiando de tono, distinto con cada semilla */
const ruido = (s, seg) => { const r = azar(s), x = new Float32Array(seg * 8000); let a = 0, b = 0, f = .3; for (let i = 0; i < x.length; i++) { if (!(i % 1500)) f = .05 + r() * 1.4; a += f * b; b += .2 * (r() - .5) - f * a - .05 * b; x[i] = b * .5; } return x; };
const junta = (...l) => { const x = new Float32Array(l.reduce((a, y) => a + y.length, 0)); let p = 0; for (const y of l) { x.set(y, p); p += y.length; } return x; };
test('la intro es lo que suena igual en dos episodios, esté donde esté', async () => {
  const sintonia = ruido(1, 30), uno = junta(ruido(2, 20), sintonia, ruido(3, 60)), dos = junta(ruido(4, 47.31), sintonia, ruido(5, 40)).map(v => v * .3);
  const a = await huella(da(uno)), b = await huella(da(dos)), c = await comun(a, b);
  assert.ok(Math.abs(c.a * PULSO - 20) < .5 && Math.abs(c.b * PULSO - 47.3) < .5 && Math.abs(c.largo * PULSO - 30) < 1, JSON.stringify(c));
  const e = await encontrar(deLetras(aLetras(a.slice(c.a, c.a + c.largo))), b);
  assert.ok(Math.abs(e.de - 47.3) < .5 && Math.abs(e.a - 77.3) < 1, JSON.stringify(e));
  assert.equal(await comun(a, a), null);   // el mismo dos veces no tiene intro: es todo igual
  assert.equal(await comun(await huella(da(ruido(6, 60))), await huella(da(ruido(7, 60)))), null);
  assert.equal(await encontrar(a.slice(c.a, c.a + c.largo), await huella(da(ruido(8, 90)))), null);
});
test('cuadra los subtítulos escuchando cuándo hablan, y si no lo ve claro no toca', async () => {
  const r = azar(9), frases = [], x = ruido(10, 600).map(v => v * .15);
  for (let t = 4; t < 590;) { const d = 1 + r() * 4; frases.push({ de: t, a: t + d + r() * .8, texto: 'x' }); for (let i = t * 8000 | 0; i < (t + d) * 8000; i++) x[i] += (r() - .5) * .5 * (1 + Math.sin(i / 300)); t += d + .4 + r() ** 3 * 14; }
  const trozos = [{ t: 0, v: await voz(da(x)) }], mal = (k, d) => frases.map(f => ({ ...f, de: (f.de - d) / k, a: (f.a - d) / k }));
  for (const [k, d] of [[1, 0], [1, 7.3], [1, -31], [25 / 23.976, 2]]) { const a = await cuadrar(mal(k, d), trozos); assert.ok(a && Math.abs(a.escala - k) < .002 && Math.abs(a.retraso - d) < .5, `${k} ${d}: ${JSON.stringify(a)}`); }
  const otra = azar(77), otros = []; for (let t = 3; t < 590;) { const d = 1 + otra() * 5; otros.push({ de: t, a: t + d, texto: 'x' }); t += d + .4 + otra() ** 3 * 14; }
  assert.equal(await cuadrar(otros, trozos), null);
});
test('las canciones suenan igual de fuerte', async () => {
  const x = ruido(11, 20), fuerte = await igualar(da(x.map(v => v * 1.2))), floja = await igualar(da(x.map(v => v * .4)));
  assert.ok(Math.abs(floja - fuerte - 9.5) < 1.5 || floja === 9, `${fuerte} ${floja}`);
  assert.equal(await igualar(da(new Float32Array(80000))), 0);
});

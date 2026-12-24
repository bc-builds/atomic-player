import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agrupar, hora, idiomaDeSub, leerNombre, nombreDe, siguiente } from '../dist/logica/nombres.mjs';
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
  assert.deepEqual([v[2], v[1], v[0]].map(x => siguiente(x, v)?.id), ['1', '0', undefined]);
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

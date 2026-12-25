// Una casa de mentira: vídeos hechos con ffmpeg, datos de Atomic Elo y Atomic Log, y apps falsas que apuntan lo que les llega
import { execFile } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

/** Un episodio que suena a lo suyo, salvo quince segundos de sintonía que empiezan en «antes» */
export const episodio = (n, antes, dura) => {
  const suyo = (k, d) => `anoisesrc=c=pink:r=44100:a=0.4:s=${n * 10 + k}:d=${d},tremolo=f=${2 + n + k}:d=0.9[s${k}]`;
  return ['-filter_complex', `${suyo(1, antes)};aevalsrc='0.3*sin(2*PI*t*(330+70*floor(mod(t*3.1,8))))+0.2*sin(2*PI*t*(900+190*floor(mod(t*1.3,6))))+0.15*sin(2*PI*t*(1500+100*floor(mod(t*4.7,11))))':s=44100:d=15[i];${suyo(2, dura - 15 - antes)};[s1][i][s2]concat=n=3:v=0:a=1[a]`];
};
const correr = promisify(execFile), FF = process.env.FFMPEG ?? 'ffmpeg';
export async function casa({ falsas = true } = {}) {
  const C = mkdtempSync(join(tmpdir(), 'casa ñu ')), dir = (...p) => { const d = join(C, ...p); mkdirSync(d, { recursive: true }); return d; };
  const disco = dir('Musica', 'Un disco'), bajados = dir('Descargas', 'Atomic Download'), elo = dir('Videos', 'Atomic Elo'), pelis = dir('Videos', 'Pelis'), apps = dir('apps');
  dir('Datos'); dir('usuario');
  const srt = (...f) => f.map(([a, b, t], i) => `${i + 1}\n00:00:${String(a).padStart(2, '0')},000 --> 00:00:${String(b).padStart(2, '0')},000\n${t}\n`).join('\n');
  writeFileSync(join(C, 'es.srt'), srt([0, 5, 'Hola, <i>qué tal</i>'], [30, 50, 'Ya son treinta\nDos líneas']));
  writeFileSync(join(C, 'fr.srt'), srt([0, 5, 'Bonjour'], [30, 50, 'Déjà trente']));
  const v = (d, s = '640x360', n = 2) => ['-f', 'lavfi', '-i', `testsrc${n}=s=${s}:r=25:d=${d}`], a = (hz, d) => ['-f', 'lavfi', '-i', `sine=${hz}:d=${d}`], h264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
  const hacer = (...x) => correr(FF, ['-v', 'error', '-y', ...x]);
  await Promise.all([
    hacer(...v(30), ...a(440, 30), ...h264, '-g', '50', '-c:a', 'aac', '-movflags', '+faststart', join(bajados, 'Un vídeo bajado #1.mp4')),
    // AC3 y dos idiomas: Chromium solo no puede
    ...[1, 2].map(n => hacer(...v(60), ...a(440, 60), ...a(880, 60), '-i', join(C, 'es.srt'), '-i', join(C, 'fr.srt'), ...[0, 1, 2, 3, 4].flatMap(i => ['-map', String(i)]), ...h264, '-g', '250', '-c:a', 'ac3', '-c:s', 'srt',
      '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=jpn', '-metadata:s:s:0', 'language=spa', '-metadata:s:s:1', 'language=fra', join(pelis, `La.Serie.S01E0${n}.1080p.mkv`))),
    hacer(...v(40, '320x240', ''), ...a(440, 40), '-c:v', 'mpeg4', '-c:a', 'mp3', join(pelis, 'La vieja (1999).avi')),
    // un mp3 con carátula, un flac sin ella y un wma, que Chromium no entiende
    hacer(...v(1, '300x300'), '-frames:v', '1', '-pix_fmt', 'yuvj420p', join(C, 'caratula.jpg')).then(() => hacer(...a(440, 20), '-i', join(C, 'caratula.jpg'), '-map', '0', '-map', '1', '-c:v', 'copy', '-c:a', 'mp3', '-disposition:v', 'attached_pic', join(disco, '1 - Primera.mp3'))),
    hacer('-f', 'lavfi', '-i', 'sine=300:d=20,volume=t/20:eval=frame', join(disco, '2 - Segunda.flac')),
    hacer(...a(880, 20), '-c:a', 'wmav2', join(disco, '10 - Última.wma')),
    hacer(...v(20, '640x360', ''), ...h264, join(elo, 'EUW1_77-1700000000000.mp4')),
  ]);
  writeFileSync(join(pelis, 'codigo.ts'), 'export {}');
  writeFileSync(join(pelis, 'rota.mp4'), 'esto no es un vídeo');
  writeFileSync(join(dir('Datos', 'Atomic Elo'), 'datos.json'), JSON.stringify({ campeones: { 222: { nombre: 'Jinx' } }, marcas: { EUW1_77: [{ id: 'a', t: 112, texto: 'Nota mía', tema: '' }] },
    partidas: [{ id: 'EUW1_77', campeon: 222, gana: true, k: 8, d: 2, a: 10, repaso: { mal: [{ t: 105, texto: 'Te pillan sola' }], bien: [] } }], videos: { EUW1_77: { fecha: 1, clips: [{ archivo: 'EUW1_77-1700000000000.mp4', de: 100, dur: 20, tam: 1 }] } } }));
  writeFileSync(join(dir('Datos', 'Atomic Log'), 'datos.json'), JSON.stringify({ version: 1, descartes: [], fichas: [{ id: '1', tipo: 'serie', titulo: 'La serie', estado: 'curso', temporada: 1, avance: 1, nota: 8 }, { id: '2', tipo: 'peli', titulo: 'La vieja', estado: 'terminado', borrada: true }] }));
  if (falsas) for (const id of ['download', 'sub', 'convert', 'send', 'log', 'french']) {
    // la de Sub deja unos subtítulos al lado del vídeo, como la de verdad
    writeFileSync(join(apps, id), `#!/bin/sh\nprintf '%s\\n' "$@" > "${apps}/${id}.txt"\n${id === 'sub' ? `f="$1"; cp "${C}/es.srt" "\${f%.*}.es.srt"\n` : ''}`);
    chmodSync(join(apps, id), 0o755);
  }
  return { C, apps, pelis, disco, bajados, elo, env: { ...process.env, HOME: join(C, 'usuario'), ATOMIC_PLAYER_CASA: C, ATOMIC_PLAYER_DATOS: join(C, 'play'), ...(falsas && { ATOMIC_PLAYER_APPS: apps }) } };
}

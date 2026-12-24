import { idioma, nombreIdioma } from './nombres';
import type { Pista, Sub } from './tipos';

export interface Dentro { dur: number; audios: Pista[]; subs: Sub[]; directo: boolean; copia: boolean; video: boolean }
const TEXTO = ['subrip', 'ass', 'ssa', 'webvtt', 'mov_text', 'text'];
/** Entiende lo que ffmpeg cuenta de un archivo */
export function leerFfmpeg(s: string): Dentro {
  const d = /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(s), caja = /^Input #0, ([^\n]+?), from/m.exec(s)?.[1] ?? '';
  const audios: Pista[] = [], subs: Sub[] = [];
  let video = '', pixel = '', nSub = 0;
  const trozos = s.split(/^\s*Stream #0:/m).slice(1);
  for (const x of trozos) {
    const m = /^\d+(?:\[[^\]]*\])?(?:\(([^)]*)\))?: (Video|Audio|Subtitle): (\w+)([^\n]*)/.exec(x);
    if (!m) continue;
    const [, lengua = '', tipo, codec, resto] = m, titulo = /^\s+title\s+: (.+)$/m.exec(x)?.[1].trim() ?? '', id = idioma(lengua);
    if (tipo === 'Video' && !video && !/attached pic/.test(resto)) { video = codec; pixel = /\b(yuvj?4\d\dp\w*|p010\w*|nv12)/.exec(resto)?.[1] ?? ''; }
    if (tipo === 'Audio') audios.push({ n: audios.length, idioma: id, titulo, codec });
    if (tipo === 'Subtitle') { const n = nSub++; if (TEXTO.includes(codec)) subs.push({ id: 'dentro:' + n, idioma: id, nombre: titulo || (id ? nombreIdioma(id) : `Pista ${n + 1}`) }); }
  }
  const ocho = /^yuvj?420p$/.test(pixel);
  const cajaBien = /mp4|matroska|webm|ogg/.test(caja), imagenBien = (video === 'h264' && ocho) || ['vp8', 'vp9', 'av1', 'hevc'].includes(video);
  const sonidoBien = !audios.length || ['aac', 'mp3', 'opus', 'vorbis', 'flac'].includes(audios[0].codec);
  const sonido = !video && audios.length > 0 && /mp3|mp4|matroska|webm|ogg|flac|wav/.test(caja) && ['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_u8', 'pcm_s16le', 'pcm_s24le', 'pcm_f32le'].includes(audios[0].codec);
  return { dur: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0, audios, subs, directo: sonido || (cajaBien && imagenBien && sonidoBien), copia: video === 'h264' && ocho, video: !!video };
}

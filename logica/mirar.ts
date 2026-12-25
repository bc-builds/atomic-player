import { idioma, nombreIdioma } from './nombres';
import type { Pista, Sub } from './tipos';

export interface Dentro { dur: number; audios: Pista[]; subs: Sub[]; directo: boolean; copia: boolean; video: boolean; /** La carátula que trae un vídeo, si es apaisada: cuál de sus imágenes es. -1 si no trae */ caratula: number; /** Con qué tipo se lo puede tragar una tele tal cual. Vacío si hay que pasarlo por ffmpeg */ tele: string }
const TEXTO = ['subrip', 'ass', 'ssa', 'webvtt', 'mov_text', 'text'];
/** Entiende lo que ffmpeg cuenta de un archivo */
export function leerFfmpeg(s: string): Dentro {
  const d = /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(s), caja = /^Input #0, ([^\n]+?), from/m.exec(s)?.[1] ?? '';
  const audios: Pista[] = [], subs: Sub[] = [];
  let video = '', pixel = '', nSub = 0, nVideo = 0, caratula = -1, canales = false;
  const trozos = s.split(/^\s*Stream #0:/m).slice(1);
  for (const x of trozos) {
    const m = /^\d+(?:\[[^\]]*\])?(?:\(([^)]*)\))?: (Video|Audio|Subtitle): (\w+)([^\n]*)/.exec(x);
    if (!m) continue;
    const [, lengua = '', tipo, codec, resto] = m, titulo = /^\s+title\s+: (.+)$/m.exec(x)?.[1].trim() ?? '', id = idioma(lengua);
    if (tipo === 'Video') { const [, w, h] = /attached pic/.test(resto) && / (\d{2,5})x(\d{2,5})\b/.exec(resto) || []; if (caratula < 0 && Number(w) >= Number(h)) caratula = nVideo; nVideo++; }
    if (tipo === 'Video' && !video && !/attached pic/.test(resto)) { video = codec; pixel = /\b(yuvj?4\d\dp\w*|p010\w*|nv12)/.exec(resto)?.[1] ?? ''; }
    if (tipo === 'Audio' && !audios.length) canales = /\b(mono|stereo|[12] channels)\b/.test(resto);
    if (tipo === 'Audio') audios.push({ n: audios.length, idioma: id, titulo, codec });
    if (tipo === 'Subtitle') { const n = nSub++; if (TEXTO.includes(codec)) subs.push({ id: 'dentro:' + n, idioma: id, nombre: titulo || (id ? nombreIdioma(id) : `Pista ${n + 1}`) }); }
  }
  const ocho = /^yuvj?420p$/.test(pixel);
  const cajaBien = /mp4|matroska|webm|ogg/.test(caja), imagenBien = (video === 'h264' && ocho) || ['vp8', 'vp9', 'av1', 'hevc'].includes(video);
  const sonidoBien = !audios.length || ['aac', 'mp3', 'opus', 'vorbis', 'flac'].includes(audios[0].codec);
  const sonido = !video && audios.length > 0 && /mp3|mp4|matroska|webm|ogg|flac|wav/.test(caja) && ['aac', 'mp3', 'opus', 'vorbis', 'flac', 'pcm_u8', 'pcm_s16le', 'pcm_s24le', 'pcm_f32le'].includes(audios[0].codec);
  // las teles son más tiquismiquis: H.264 u VP8 y sonido de dos canales
  const suena = (...l: string[]) => !audios.length || (canales && l.includes(audios[0].codec));
  const tele = !video ? !audios.length || !canales ? '' : /\bmp3\b/.test(caja) && audios[0].codec === 'mp3' ? 'audio/mpeg' : /mp4/.test(caja) && audios[0].codec === 'aac' ? 'audio/mp4' : /flac/.test(caja) && audios[0].codec === 'flac' ? 'audio/flac' : /wav/.test(caja) && audios[0].codec === 'pcm_s16le' ? 'audio/wav' : /ogg/.test(caja) && ['opus', 'vorbis'].includes(audios[0].codec) ? 'audio/ogg' : ''
    : /mp4/.test(caja) && video === 'h264' && ocho && suena('aac', 'mp3') ? 'video/mp4' : /webm/.test(caja) && video === 'vp8' && suena('opus', 'vorbis') ? 'video/webm' : '';
  return { tele, caratula, dur: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0, audios, subs, directo: sonido || (cajaBien && imagenBien && sonidoBien), copia: video === 'h264' && ocho, video: !!video };
}

import { app } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { Readable } from 'node:stream';

const win = process.platform === 'win32';
const programa = () => win ? join(app.isPackaged ? process.resourcesPath : join(__dirname, '..', 'bin', 'win32'), 'ffmpeg.exe') : 'ffmpeg';
const vivos = new Set<ChildProcess>();
function lanzar(args: string[]) {
  const p = spawn(programa(), ['-hide_banner', '-nostdin', ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  vivos.add(p);
  p.on('close', () => vivos.delete(p));
  p.on('error', e => { vivos.delete(p); console.error('ffmpeg', e.message); });
  return p;
}
export const pararTodo = () => { for (const p of vivos) p.kill('SIGKILL'); };

export function correr(args: string[], tope = 60_000): Promise<{ codigo: number | null; dicho: string }> {
  return new Promise((ok, mal) => {
    const p = lanzar(args), reloj = setTimeout(() => p.kill('SIGKILL'), tope);
    let dicho = '';
    p.stdout!.resume();
    p.stderr!.on('data', d => { dicho = (dicho + d).slice(-60000); });
    p.on('error', mal);
    p.on('close', codigo => { clearTimeout(reloj); ok({ codigo, dicho }); });
  });
}
export const contar = async (ruta: string) => (await correr(['-i', ruta])).dicho;

/** La imagen más cercana a ese segundo, en pequeño. Sin buscarla exacta: así sale al momento */
export const fotograma = (ruta: string, t: number) => sacar(['-v', 'error', '-ss', String(t), '-noaccurate_seek', '-i', ruta, '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '6', '-f', 'mjpeg', 'pipe:1']);
function sacar(args: string[]): Promise<Buffer> {
  return new Promise((ok, mal) => {
    const p = lanzar(args), trozos: Buffer[] = [], reloj = setTimeout(() => p.kill('SIGKILL'), 8000);
    p.stdout!.on('data', d => trozos.push(d));
    p.stderr!.resume();
    p.on('error', mal);
    p.on('close', () => { clearTimeout(reloj); if (trozos.length) ok(Buffer.concat(trozos)); else mal(Error('sin imagen')); });
  });
}

/** La carátula en grande. Vacía si no trae */
export function portada(ruta: string, cual: number, t: number): Promise<Buffer> {
  return sacar(['-v', 'error', ...(t ? ['-ss', String(t)] : []), '-i', ruta, '-map', `0:v:${cual}`, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', '-f', 'mjpeg', 'pipe:1']);
}

/** Un trozo del sonido en crudo, un canal a 8000 por segundo: para compararlo, no para oírlo. Lo entiende logica/oido.ts */
export function oido(ruta: string, desde: number, dura: number, audio: number): ReadableStream {
  const p = lanzar(['-v', 'error', '-ss', String(desde), '-t', String(dura), '-i', ruta, '-map', `0:a:${audio}`, '-vn', '-sn', '-dn', '-ac', '1', '-af', 'aresample=8000:async=1:first_pts=0', '-f', 's16le', 'pipe:1']);
  p.stderr!.resume();
  p.stdout!.on('close', () => p.kill('SIGKILL'));
  return Readable.toWeb(p.stdout!) as ReadableStream;
}

let sonando: ChildProcess | null = null;
/** El vídeo desde un segundo, en trozos de mp4 que Chromium entiende. Los tiempos son los del archivo, no empiezan de cero */
export function flujo(ruta: string, desde: number, audio: number, copia: boolean, video: boolean): ReadableStream {
  sonando?.kill('SIGKILL');   // solo se ve un vídeo a la vez
  const imagen = copia ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-g', '50', '-vf', "scale='min(1920,iw)':-2"];
  const p = sonando = lanzar(['-v', 'error', '-copyts', '-start_at_zero', ...(desde > 0 ? ['-ss', String(desde)] : []), '-i', ruta, ...(video ? ['-map', '0:v:0'] : []), '-map', `0:a:${audio}?`, '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
    ...(video ? imagen : ['-vn']), '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000',
    '-movflags', '+frag_keyframe+empty_moov+default_base_moof+frag_discont+negative_cts_offsets', '-frag_duration', '2000000', '-f', 'mp4', 'pipe:1']);
  p.stderr!.on('data', d => console.error('ffmpeg:', String(d).slice(0, 300)));
  p.stdout!.on('close', () => p.kill('SIGKILL'));   // la interfaz ha dejado de leer
  return Readable.toWeb(p.stdout!) as ReadableStream;
}
/** En qué segundo está la imagen entera desde la que se puede empezar a copiar */
export function clave(ruta: string, t: number): Promise<number> {
  return new Promise(ok => {
    const p = lanzar(['-v', 'error', '-ss', String(t), '-noaccurate_seek', '-copyts', '-start_at_zero', '-i', ruta, '-map', '0:v:0', '-c', 'copy', '-frames:v', '1', '-f', 'framecrc', 'pipe:1']), reloj = setTimeout(() => p.kill('SIGKILL'), 10_000);
    let s = '';
    p.stdout!.on('data', d => { s += d; });
    p.stderr!.resume();
    p.on('error', () => ok(-1));
    p.on('close', () => { clearTimeout(reloj); const b = /^#tb 0: (\d+)\/(\d+)/m.exec(s), m = /^0,\s*-?\d+,\s*(-?\d+)/m.exec(s); ok(b && m ? Math.max(0, Number(m[1]) * Number(b[1]) / Number(b[2])) : -1); });
  });
}
const paraTele = new Set<ChildProcess>();
/** Para la tele: un mp4 seguido que empieza en cero, que es como lo entiende. «de» es el segundo del vídeo que hace de cero; copiando, uno de los de clave() */
export function flujoTele(ruta: string, de: number, audio: number, copia: boolean, video: boolean): Readable {
  pararFlujoTele();
  const suma = `aresample=48000:async=1:first_pts=0`;
  const p = lanzar(['-v', 'error', ...(de > 0 ? ['-ss', String(copia ? de + .001 : de)] : []), ...(copia ? ['-noaccurate_seek', '-copyts', '-start_at_zero'] : []), '-i', ruta, ...(video ? ['-map', '0:v:0'] : ['-vn']), '-map', `0:a:${audio}?`, '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1',
    ...(!video ? [] : copia ? ['-c:v', 'copy', '-bsf:v', `setts=ts=TS-${de}/TB`] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-maxrate', '12M', '-bufsize', '12M', '-profile:v', 'high', '-level', '4.1', '-pix_fmt', 'yuv420p', '-g', '50', '-vf', "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,fps='min(30,source_fps)'"]),
    '-af', copia ? `atrim=start=${de},asetpts=PTS-${de}/TB,${suma}` : suma, '-c:a', 'aac', '-b:a', '192k', '-ac', '2',
    '-movflags', '+frag_keyframe+empty_moov+default_base_moof+negative_cts_offsets', '-frag_duration', '2000000', '-f', 'mp4', 'pipe:1']);
  paraTele.add(p);
  p.stderr!.on('data', d => console.error('ffmpeg:', String(d).slice(0, 300)));
  p.on('close', () => paraTele.delete(p));
  p.stdout!.on('close', () => p.kill('SIGKILL'));
  return p.stdout!;
}
export const pararFlujoTele = () => { for (const p of paraTele) p.kill('SIGKILL'); };
export const pararFlujo = () => { sonando?.kill('SIGKILL'); sonando = null; };

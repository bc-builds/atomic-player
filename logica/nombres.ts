import type { Video } from './tipos';

export interface Titulo { titulo: string; temporada?: number; episodio?: number; anio?: number }
export const sinExtension = (n: string) => n.replace(/\.[a-z0-9]{2,4}$/i, '');
export const extension = (n: string) => /\.([a-z0-9]{2,4})$/i.exec(n)?.[1].toLowerCase() ?? '';
export const VIDEOS = ['mp4', 'mkv', 'webm', 'mov', 'm4v', 'avi', 'wmv', 'flv', 'mpg', 'mpeg', 'm2ts', 'mts', 'ts', 'ogv', '3gp'];
export const AUDIOS = ['mp3', 'm4a', 'wav', 'flac', 'ogg', 'oga', 'opus', 'aac', 'wma', 'aiff', 'aif', 'm4b', 'mka', 'amr'];
export const esAudio = (v: { nombre: string }) => AUDIOS.includes(extension(v.nombre));
/** Lo que se le pone al nombre de un videoclip: «(Official Video)», «[Lyric Video]», «(Videoclip oficial)»… */
const CLIP = String.raw`(?:official (?:hd |4k )?(?:music )?(?:video|audio|visuali[sz]er|lyric)|(?:music|lyrics?) video|video ?clip|v[ií]deo ?(?:clip )?oficial|v[ií]deo (?:musical|con letra)|clip officiel|visuali[sz]er)`;
const ES_CLIP = new RegExp(String.raw`\b${CLIP}|[(\[]m/?v[)\]]`, 'i'), SU_NOTA = new RegExp(String.raw`\s*(?:\([^()]*${CLIP}[^()]*\)|\[[^\[\]]*${CLIP}[^\[\]]*\]|[(\[]m/?v[)\]])`, 'gi');
/** Un vídeo que es una canción, por su nombre o por estar con la música. Si no acierta se le dice a mano: esMusica, en ui/memoria.ts */
export const esClip = (v: Video) => !esAudio(v) && !v.titulo && leerNombre(v.nombre).episodio === undefined && (v.origen === 'musica' || /^(m[uú]sica|music|videoclips?|music videos?)$/i.test(v.carpeta) || ES_CLIP.test(v.nombre.replace(/[._]+/g, ' ')));
export const SUBS = ['srt', 'vtt', 'ass', 'ssa'];
export const normal = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const RUIDO = /\b(2160p|1440p|1080p|720p|480p|360p|4k|uhd|hdr|hdr10|bluray|blu-ray|brrip|bdrip|dvdrip|web-?dl|webrip|hdtv|hdrip|remux|x26[45]|h ?26[45]|hevc|avc|xvid|divx|10bit|aac|ac3|dts|ddp?5? ?1|castellano|latino|vose|dual|multi|proper|repack|extended)\b/i;
const EPISODIO = /(?:^|[ \-[(])(?:s(\d{1,2}) ?e(\d{1,3})|(\d{1,2})x(\d{1,3})|(?:t|temporada )(\d{1,2}) ?(?:e|ep|cap|episodio|capitulo|capítulo) ?(\d{1,3}))(?!\d)/i;

/** Saca del nombre del archivo lo que se puede: «La.Serie.S02E05.1080p.WEB-DL.mkv» es La Serie, temporada 2, episodio 5 */
export function leerNombre(nombre: string): Titulo {
  const base = sinExtension(nombre);
  // los puntos y guiones bajos hacen de espacio solo si no hay espacios de verdad
  let s = (/ /.test(base) ? base : base.replace(/[._]+/g, ' ')).replace(/\s+/g, ' ').trim();
  const r: Titulo = { titulo: '' }, e = EPISODIO.exec(s);
  if (e) {
    r.temporada = Number(e[1] ?? e[3] ?? e[5]);
    r.episodio = Number(e[2] ?? e[4] ?? e[6]);
    if (e.index > 0) s = s.slice(0, e.index);
    else s = s.slice(e[0].length);
  }
  const a = /[ (\[]((?:19|20)\d\d)(?=[)\] ]|$)/.exec(s);
  // un año suelto solo cuenta entre paréntesis o si detrás va la calidad: «Blade Runner 2049» se queda como está
  if (a && a.index > 0 && (/[([]/.test(a[0]) || RUIDO.test(s.slice(a.index + a[0].length)))) { r.anio = Number(a[1]); s = s.slice(0, a.index); }
  const ruido = RUIDO.exec(s);
  if (ruido && ruido.index > 0) s = s.slice(0, ruido.index);
  r.titulo = s.replace(/\[[^\]]*\]?/g, ' ').replace(/[([\s-]+$/, '').replace(/^[\s\-.]+/, '').replace(/\s+/g, ' ').trim() || sinExtension(nombre);
  return r;
}
export const capitulo = (t: Titulo) => t.episodio === undefined ? '' : `T${t.temporada} E${t.episodio}`;
export const nombreDe = (v: Video) => { if (v.titulo) return v.titulo; if (esAudio(v)) return sinExtension(v.nombre); const t = leerNombre(esClip(v) ? v.nombre.replace(SU_NOTA, '') : v.nombre); return [t.titulo, capitulo(t)].filter(Boolean).join(' / '); };

/** El episodio que va después, si está. La música va por su cola: logica/cola.ts */
export function siguiente(v: Video, todos: Video[]): Video | null {
  const t = leerNombre(v.nombre);
  if (esAudio(v) || t.episodio === undefined) return null;
  const orden = (x: Titulo) => x.temporada! * 1000 + x.episodio!, mio = orden(t);
  const van = todos.map(x => ({ x, t: leerNombre(x.nombre) }))
    .filter(y => y.x.id !== v.id && y.t.episodio !== undefined && normal(y.t.titulo) === normal(t.titulo) && orden(y.t) > mio)
    .sort((a, b) => orden(a.t) - orden(b.t))[0];
  // solo el que toca de verdad: si falta uno en medio, no se lo salta sin avisar
  return van && ((van.t.temporada === t.temporada && van.t.episodio === t.episodio! + 1) || (van.t.temporada === t.temporada! + 1 && van.t.episodio === 1)) ? van.x : null;
}

/** Una serie con todos sus episodios, en orden */
export interface Serie { clave: string; titulo: string; videos: Video[] }
/** «La Serie» y «la.serie» son la misma. '' si el vídeo no es un episodio */
export const claveSerie = (v: Video) => { const t = leerNombre(v.nombre); return v.titulo || esAudio(v) || t.episodio === undefined ? '' : normal(t.titulo); };
/** Junta los episodios de cada serie en el sitio del primero que salga. Uno suelto se queda suelto */
export function agrupar(videos: Video[]): (Video | Serie)[] {
  const series = new Map<string, Serie>(), salen: (Video | Serie)[] = [];
  for (const v of videos) {
    const clave = claveSerie(v), ya = series.get(clave);
    if (!clave) salen.push(v);
    else if (ya) ya.videos.push(v);
    else { const s = { clave, titulo: leerNombre(v.nombre).titulo, videos: [v] }; series.set(clave, s); salen.push(s); }
  }
  const orden = (v: Video) => { const t = leerNombre(v.nombre); return t.temporada! * 1000 + t.episodio!; };
  return salen.map(x => { if (!('videos' in x)) return x; x.videos.sort((a, b) => orden(a) - orden(b)); return x.videos.length > 1 ? x : x.videos[0]; });
}

const IDIOMAS: [string, string, ...string[]][] = [['es', 'Español', 'spa', 'esp', 'cas', 'spanish', 'castellano', 'es-es', 'es-419', 'lat'], ['ca', 'Catalán', 'cat'], ['en', 'Inglés', 'eng', 'english'], ['fr', 'Francés', 'fra', 'fre', 'french'],
  ['it', 'Italiano', 'ita'], ['pt', 'Portugués', 'por', 'pt-br'], ['de', 'Alemán', 'ger', 'deu'], ['ja', 'Japonés', 'jpn', 'jp'], ['ko', 'Coreano', 'kor'], ['zh', 'Chino', 'chi', 'zho'], ['ru', 'Ruso', 'rus'], ['gl', 'Gallego', 'glg'], ['eu', 'Euskera', 'eus', 'baq']];
/** «spa», «esp» o «es» son todos «es» */
export const idioma = (x: string) => { const l = x.toLowerCase(); return IDIOMAS.find(i => i.includes(l) && i[1] !== l)?.[0] ?? (/^[a-z]{2,3}$/.test(l) && l !== 'und' ? l : ''); };
export const nombreIdioma = (x: string) => IDIOMAS.find(i => i[0] === idioma(x))?.[1] ?? x.toUpperCase();

/** De «Peli.es.srt», con el vídeo «Peli.mkv», saca «es». null si el archivo no es de ese vídeo */
export function idiomaDeSub(video: string, sub: string): string | null {
  const v = sinExtension(video).toLowerCase(), s = sinExtension(sub);
  if (!SUBS.includes(extension(sub)) || !(s.toLowerCase() === v || s.toLowerCase().startsWith(v + '.'))) return null;
  return idioma(s.slice(v.length + 1).split('.').find(p => idioma(p)) ?? '');
}
export const hora = (s: number) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

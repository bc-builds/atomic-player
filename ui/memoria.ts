import { esAudio, esClip } from '../logica/nombres';
import type { Video } from '../logica/tipos';
import { puente } from './puente';
import type { Sonido } from './sonido';

/** Por dónde vas en cada vídeo. Se reconoce por nombre y tamaño: así sigue sirviendo aunque lo cambies de carpeta */
export interface Recuerdo { t: number; dur: number; visto?: boolean; cuando: number; audio?: number; sub?: string; sub2?: string; retraso?: number; /** Los de otra copia van más deprisa o más despacio */ escala?: number; /** Los subtítulos que ya se han intentado cuadrar solos */ cuadrado?: string;
  /** Dónde está la intro en este, si se ha encontrado sola (a > 0), y con quién se ha comparado */ intro?: { de: number; a: number; con: string } }
export interface Gustos { volumen: number; idioma?: string; letra: 'pequena' | 'normal' | 'grande'; sonido?: Sonido; azar?: boolean; repetir?: '' | 'todo' | 'una'; /** false: que cada canción suene como venga */ igual?: boolean; /** Los videoclips, con la carátula en vez de la imagen */ caratula?: boolean }
const leer = <T>(k: string, si: T): T => { try { return { ...si, ...JSON.parse(puente.leer(k) ?? '{}') }; } catch { return si; } };
const recuerdos = leer<Record<string, Recuerdo>>('recuerdos', {});
export const gustos = leer<Gustos>('gustos', { volumen: 1, letra: 'normal' });
const guardar = (k: string, x: unknown) => { try { puente.guardar(k, JSON.stringify(x)); } catch { /* sin memoria también se ve */ } };
export const clave = (v: Video) => `${v.nombre}|${v.bytes}`;

export const recuerdo = (v: Video): Recuerdo | undefined => recuerdos[clave(v)];
export function recordar(v: Video, x: Partial<Recuerdo>) {
  recuerdos[clave(v)] = { ...(recuerdo(v) ?? { t: 0, dur: 0 }), ...x, cuando: Date.now() };
  const l = Object.keys(recuerdos);
  if (l.length > 2000) for (const k of l.sort((a, b) => recuerdos[a].cuando - recuerdos[b].cuando).slice(0, 200)) delete recuerdos[k];
  guardar('recuerdos', recuerdos);
}
export function olvidar(v: Video) { delete recuerdos[clave(v)]; guardar('recuerdos', recuerdos); }
export function gusto(x: Partial<Gustos>) { Object.assign(gustos, x); guardar('gustos', gustos); }
export const aMedias = (v: Video) => { const r = recuerdo(v); return !!r && !r.visto && r.t > 15 && !corto(v, r.dur); };
/** Dónde está la intro de cada serie. Se marca una vez y vale para todos sus episodios */
export interface Intro { de: number; a: number; sola?: boolean; /** No la quieres para nada */ no?: boolean; /** Cómo suena, para reconocerla en cualquier episodio aunque cambie de sitio */ huella?: string }
const intros = leer<Record<string, Intro>>('intros', {});
export const intro = (serie: string): Intro | undefined => intros[serie];
export function ponerIntro(serie: string, x: Intro | null) { if (x) intros[serie] = x; else delete intros[serie]; guardar('intros', intros); }
/** Tus listas de música. Cada canción va por nombre y tamaño, como los recuerdos */
export interface Lista { nombre: string; claves: string[] }
let { listas } = leer<{ listas: Lista[] }>('listas', { listas: [] });
export const lasListas = () => listas;
export function ponerLista(nombre: string, claves: string[] | null, antes = nombre) {
  const i = listas.findIndex(l => l.nombre === antes);
  if (!claves) listas = listas.filter(l => l.nombre !== antes); else if (i < 0) listas = [...listas, { nombre, claves }]; else listas[i] = { nombre, claves };
  guardar('listas', { listas });
}
/** Los vídeos que has dicho tú que son un videoclip o que no */
const clips = leer<Record<string, boolean>>('clips', {});
export const videoclip = (v: Video) => !esAudio(v) && (clips[clave(v)] ?? esClip(v));
export function ponerClip(v: Video, si: boolean) { clips[clave(v)] = si; guardar('clips', clips); }
/** Una canción, tenga imagen o no */
export const esMusica = (v: Video) => esAudio(v) || videoclip(v);
/** Una canción se oye entera cada vez; un pódcast, un audiolibro o un concierto sí sigue donde ibas */
export const corto = (v: Video, dur: number) => esMusica(v) && dur < 900;
/** De esta no se ve la imagen: o no tiene, o no la quieres */
export const sinImagen = (v: Video) => esAudio(v) || (!!gustos.caratula && videoclip(v));
/** Los decibelios que hay que moverle a cada canción */
const fuerzas = leer<Record<string, number>>('fuerzas', {});
export const fuerza = (v: Video): number | undefined => fuerzas[clave(v)];
export function ponerFuerza(v: Video, db: number) {
  fuerzas[clave(v)] = db;
  const l = Object.keys(fuerzas);
  if (l.length > 5000) for (const k of l.slice(0, 500)) delete fuerzas[k];
  guardar('fuerzas', fuerzas);
}
/** La última novedad que ya has leído. 0 si nunca se ha apuntado: recién instalada */
export const leida = () => leer('novedades', { n: 0 }).n;
export const apuntarLeida = (n: number) => guardar('novedades', { n });

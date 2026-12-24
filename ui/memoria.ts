import type { Video } from '../logica/tipos';
import { puente } from './puente';
import type { Sonido } from './sonido';

/** Por dónde vas en cada vídeo. Se reconoce por nombre y tamaño: así sigue sirviendo aunque lo cambies de carpeta */
export interface Recuerdo { t: number; dur: number; visto?: boolean; cuando: number; audio?: number; sub?: string; sub2?: string; retraso?: number }
export interface Gustos { volumen: number; idioma?: string; letra: 'pequena' | 'normal' | 'grande'; sonido?: Sonido }
const leer = <T>(k: string, si: T): T => { try { return { ...si, ...JSON.parse(puente.leer(k) ?? '{}') }; } catch { return si; } };
const recuerdos = leer<Record<string, Recuerdo>>('recuerdos', {});
export const gustos = leer<Gustos>('gustos', { volumen: 1, letra: 'normal' });
const guardar = (k: string, x: unknown) => { try { puente.guardar(k, JSON.stringify(x)); } catch { /* sin memoria también se ve */ } };
const clave = (v: Video) => `${v.nombre}|${v.bytes}`;

export const recuerdo = (v: Video): Recuerdo | undefined => recuerdos[clave(v)];
export function recordar(v: Video, x: Partial<Recuerdo>) {
  recuerdos[clave(v)] = { ...(recuerdo(v) ?? { t: 0, dur: 0 }), ...x, cuando: Date.now() };
  const l = Object.keys(recuerdos);
  if (l.length > 2000) for (const k of l.sort((a, b) => recuerdos[a].cuando - recuerdos[b].cuando).slice(0, 200)) delete recuerdos[k];
  guardar('recuerdos', recuerdos);
}
export function olvidar(v: Video) { delete recuerdos[clave(v)]; guardar('recuerdos', recuerdos); }
export function gusto(x: Partial<Gustos>) { Object.assign(gustos, x); guardar('gustos', gustos); }
export const aMedias = (v: Video) => { const r = recuerdo(v); return !!r && !r.visto && r.t > 15; };
/** Dónde está la intro de cada serie. Se marca una vez y vale para todos sus episodios */
export interface Intro { de: number; a: number; sola?: boolean }
const intros = leer<Record<string, Intro>>('intros', {});
export const intro = (serie: string): Intro | undefined => intros[serie];
export function ponerIntro(serie: string, x: Intro | null) { if (x) intros[serie] = x; else delete intros[serie]; guardar('intros', intros); }
/** La última novedad que ya has leído. 0 si nunca se ha apuntado: recién instalada */
export const leida = () => leer('novedades', { n: 0 }).n;
export const apuntarLeida = (n: number) => guardar('novedades', { n });

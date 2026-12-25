import { esAudio } from './nombres';
import type { Video } from './tipos';

/** Las canciones de la misma carpeta, en orden. «es» dice qué es una canción: los videoclips también valen */
export function disco(v: Video, todos: Video[], es: (x: Video) => boolean = esAudio): Video[] {
  const yo = todos.find(x => x.id === v.id) ?? v;
  const l = todos.filter(x => es(x) && x.carpeta === yo.carpeta && x.origen === yo.origen).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  return l.length ? l : [v];
}
/** Al azar, con la que suena la primera */
export function barajar(l: Video[], primera: Video, azar = Math.random): Video[] {
  const r = l.filter(x => x.id !== primera.id);
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return [primera, ...r];
}
/** La de antes (-1) o la de después (1). «vuelta»: tras la última viene la primera */
export function paso(orden: Video[], v: Video, cuanto: 1 | -1, vuelta: boolean): Video | null {
  const i = orden.findIndex(x => x.id === v.id), n = orden.length;
  return i < 0 ? null : orden[vuelta ? (i + cuanto + n) % n : i + cuanto] ?? null;
}

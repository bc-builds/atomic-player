import { app } from 'electron';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { AUDIOS, extension, idiomaDeSub, nombreIdioma, VIDEOS } from '../logica/nombres';
import type { EnLog, Marca, Origen, Sub, Video } from '../logica/tipos';

const TOPE = 5000;
/** Lee el JSON de otra app Atomic. Solo se leen, nunca se tocan. Si no está o ha cambiado de forma, como si no hubiera nada */
const leidos = new Map<string, { cuando: number; x: any }>();
function json(f: string): any {
  try {
    const cuando = statSync(f).mtimeMs, ya = leidos.get(f);
    if (ya?.cuando === cuando) return ya.x;
    const x = JSON.parse(readFileSync(f, 'utf8'));
    leidos.set(f, { cuando, x });
    return x;
  } catch { return null; }
}
const datosDe = (nombre: string, f: string) => json(join(app.getPath('appData'), nombre, f));

/** Dónde guarda cada app lo suyo, contando con que hayas cambiado la carpeta */
export function sitios(mias: string[]): { ruta: string; origen: Origen; hondo: number }[] {
  const bajadas = app.getPath('downloads'), videos = app.getPath('videos');
  const de = (cambiada: unknown, serie: string) => typeof cambiada === 'string' && cambiada && existsSync(cambiada) ? cambiada : serie;
  return [
    { ruta: de(json(join(homedir(), '.atomic-download', 'ajustes.json'))?.carpeta, join(bajadas, 'Atomic Download')), origen: 'download' as const, hondo: 3 },
    { ruta: de(datosDe('Atomic Convert', 'ajustes.json')?.carpeta, join(bajadas, 'Atomic Convert')), origen: 'convert' as const, hondo: 3 },
    { ruta: de(datosDe('Atomic Send', 'ajustes.json')?.carpeta, join(bajadas, 'Atomic Send')), origen: 'send' as const, hondo: 3 },
    { ruta: join(bajadas, 'Atomic Sub'), origen: 'sub' as const, hondo: 3 },
    { ruta: join(videos, 'Atomic Elo'), origen: 'elo' as const, hondo: 1 },
    ...mias.map(ruta => ({ ruta, origen: 'carpeta' as const, hondo: 6 })),
    { ruta: videos, origen: 'videos' as const, hondo: 5 },
    { ruta: bajadas, origen: 'descargas' as const, hondo: 4 },
    { ruta: app.getPath('music'), origen: 'musica' as const, hondo: 5 },
  ];
}
export const idDe = (ruta: string) => createHash('sha1').update(ruta).digest('hex').slice(0, 16);

/** El campeón, el resultado y los momentos que Atomic Elo ha señalado en cada partida grabada */
function deElo(archivo: string): Pick<Video, 'titulo' | 'marcas'> {
  try {
    const d = datosDe('Atomic Elo', 'datos.json');
    for (const [clave, v] of Object.entries<any>(d?.videos ?? {})) {
      const i = v.clips.findIndex((c: any) => c.archivo === archivo);
      if (i < 0) continue;
      const p = d.partidas.find((x: any) => String(x.id) === clave), c = v.clips[i];
      const quien = p && d.campeones[p.campeon]?.nombre;
      const marcas: Marca[] = [...(p?.repaso?.mal ?? []), ...(d.marcas?.[clave] ?? [])].map((m: any) => ({ t: m.t - c.de, texto: String(m.texto ?? '') }))
        .filter(m => m.t >= 0 && m.t < c.dur && m.texto).sort((a, b) => a.t - b.t);
      return { marcas, ...(quien && { titulo: `${quien} / ${p.gana ? 'victoria' : 'derrota'} / ${p.k}-${p.d}-${p.a}${v.clips.length > 1 ? ` / parte ${i + 1}` : ''}` }) };
    }
  } catch { /* otra versión de Elo: se queda con el nombre del archivo */ }
  return {};
}

export async function fichar(ruta: string, origen: Origen, s?: { size: number; mtimeMs: number }): Promise<Video> {
  const { size, mtimeMs } = s ?? await stat(ruta), nombre = basename(ruta);
  return { id: idDe(ruta), nombre, bytes: size, fecha: mtimeMs, carpeta: basename(dirname(ruta)), origen, ...(origen === 'elo' ? deElo(nombre) : {}) };
}

export async function buscar(mias: string[], rutas: Map<string, string>): Promise<Video[]> {
  const todos = sitios(mias), propias = new Set(todos.map(x => x.ruta)), salen: Video[] = [], vistos = new Set<string>();
  async function mirar(dir: string, origen: Origen, hondo: number) {
    let hay;
    try { hay = await readdir(dir, { withFileTypes: true }); } catch { return; }   // no existe o no me deja
    for (const e of hay) {
      if (salen.length >= TOPE) return;
      const r = join(dir, e.name);
      if (e.isDirectory()) {
        // la carpeta de otra app ya se mira por su cuenta
        if (hondo > 1 && !e.name.startsWith('.') && e.name !== 'node_modules' && !propias.has(r)) await mirar(r, origen, hondo - 1);
      } else if (e.isFile() && !e.name.startsWith('.') && [...VIDEOS, ...AUDIOS].includes(extension(e.name)) && !vistos.has(r)) {
        vistos.add(r);
        try {
          const s = await stat(r);
          if (!s.size || (extension(e.name) === 'ts' && s.size < 1e6)) continue;   // .ts también es TypeScript
          const v = await fichar(r, origen, s);
          rutas.set(v.id, r);
          salen.push(v);
        } catch { /* se ha borrado mientras miraba */ }
      }
    }
  }
  for (const x of todos) await mirar(x.ruta, x.origen, x.hondo);
  return salen;
}
export const origenDe = (ruta: string, mias: string[]): Origen => sitios(mias).find(x => ruta.startsWith(x.ruta + sep))?.origen ?? 'carpeta';

/** Los subtítulos que hay al lado del vídeo, que es donde los deja Atomic Sub, y los de su carpeta de Descargas */
export async function subsDe(ruta: string): Promise<(Sub & { ruta: string })[]> {
  const salen: (Sub & { ruta: string })[] = [];
  for (const dir of new Set([dirname(ruta), join(app.getPath('downloads'), 'Atomic Sub')])) {
    let hay: string[] = [];
    try { hay = (await readdir(dir)).sort(); } catch { continue; }
    for (const n of hay) {
      const id = idiomaDeSub(basename(ruta), n);
      if (id !== null) salen.push({ id: 'fuera:' + idDe(join(dir, n)), idioma: id, nombre: id ? nombreIdioma(id) : n, ruta: join(dir, n) });
    }
  }
  return salen;
}

export function enLog(): EnLog[] {
  const f = datosDe('Atomic Log', 'datos.json')?.fichas;
  return !Array.isArray(f) ? [] : f.filter((x: any) => x && !x.borrada && (x.tipo === 'serie' || x.tipo === 'peli') && typeof x.titulo === 'string')
    .map((x: any) => ({ tipo: x.tipo, titulo: x.titulo, estado: String(x.estado), nota: x.nota, temporada: x.temporada, avance: x.avance, anio: x.anio }));
}

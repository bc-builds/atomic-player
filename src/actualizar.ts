import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const REPOSITORIO = 'bc-builds/atomic-player';
export const LISTA = `https://api.github.com/repos/${REPOSITORIO}/releases?per_page=30`;
const HORA = 3_600_000, INTENTOS = 2;   // si una versión no se deja instalar sola, se queda solo el botón

export interface Nueva { version: string; url: string; sha256: string }
/** «sola» es que ya está bajada y se pondrá al cerrar */
export interface Novedad { version: string; sola: boolean }
interface Opciones {
  version: string; lista: string; carpeta: string;
  pedir: (url: string, o?: { headers?: Record<string, string>; signal?: AbortSignal; cache?: 'no-store' }) => Promise<Response>;
  apuntar: (texto: string) => void;
  alHaber: (n: Novedad | null) => void;
  lanzar?: (exe: string, args: string[]) => void;
}

const numeros = (v: string) => v.split('.').map(n => parseInt(n, 10) || 0);
/** Por números, no por letras: la 1.9.10 es más nueva que la 1.9.9 */
export function esMasNueva(a: string, b: string): boolean {
  const x = numeros(a), y = numeros(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d > 0; }
  return false;
}
/** La más nueva que traiga instalador de Windows. Las que solo llevan el APK no son para aquí */
export function elegir(lista: any, mia: string): Nueva | null {
  let mejor: Nueva | null = null;
  for (const v of Array.isArray(lista) ? lista : []) {
    const version = /^v(\d+(?:\.\d+)+)$/.exec(v?.tag_name ?? '')?.[1];
    const exe = (v?.assets ?? []).find((a: any) => /^Atomic-Player-Instalador-.*\.exe$/.test(a?.name ?? ''));
    const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(exe?.digest ?? '')?.[1].toLowerCase();
    if (version && !v.draft && !v.prerelease && sha256 && esMasNueva(version, mejor?.version ?? mia)) mejor = { version, url: exe.browser_download_url, sha256 };
  }
  return mejor;
}
function suma(f: string): string {
  const h = createHash('sha256'), b = Buffer.alloc(1 << 20), d = openSync(f, 'r');
  try { for (let n; (n = readSync(d, b, 0, b.length, null));) h.update(b.subarray(0, n)); } finally { closeSync(d); }
  return h.digest('hex');
}
const instalador = (exe: string, args: string[]) => {
  const p = spawn(exe, args, { detached: true, stdio: 'ignore' });
  p.on('error', () => {});
  if (!p.pid) throw Error('no arranca el instalador');
  p.unref();
};

/** Baja la versión nueva por detrás, comprueba que es la publicada y la instala sin preguntar al cerrar */
export class Actualizador {
  private lista: Nueva | null = null;
  private bajando: Promise<string> | null = null;
  private reloj?: ReturnType<typeof setTimeout>;
  hay: Novedad | null = null;
  constructor(private o: Opciones) {}
  private get dir() { return join(this.o.carpeta, 'actualizacion'); }
  private get apuntes() { return join(this.o.carpeta, 'actualizaciones.json'); }

  intentos(version: string): number { try { const x = JSON.parse(readFileSync(this.apuntes, 'utf8')); return x.version === version ? Number(x.n) || 0 : 0; } catch { return 0; } }
  private fallo(version: string) { writeFileSync(this.apuntes, JSON.stringify({ version, n: this.intentos(version) + 1 })); }
  private avisar(n: Novedad | null) { this.hay = n; this.o.alHaber(n); }

  private async buscar(): Promise<Nueva | null> {
    const r = await this.o.pedir(this.o.lista, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(15_000), cache: 'no-store' });
    if (!r.ok) throw Error(`GitHub contesta ${r.status}`);
    return elegir(await r.json(), this.o.version);
  }
  private bajar(n: Nueva): Promise<string> {
    return this.bajando ??= this.traer(n).finally(() => { this.bajando = null; });
  }
  private async traer(n: Nueva): Promise<string> {
    const exe = join(this.dir, `Atomic-Player-Instalador-${n.version}.exe`), medio = exe + '.medio';
    if (existsSync(exe) && suma(exe) === n.sha256) return exe;
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
    const r = await this.o.pedir(n.url);
    if (!r.ok || !r.body) throw Error(`la descarga contesta ${r.status}`);
    const h = createHash('sha256');
    await pipeline(Readable.fromWeb(r.body as never), new Transform({ transform(t, _c, sigue) { h.update(t); sigue(null, t); } }), createWriteStream(medio));
    if (h.digest('hex') !== n.sha256) {
      rmSync(medio, { force: true });
      this.fallo(n.version);
      throw Error(`el instalador de la ${n.version} no coincide con el publicado: borrado`);
    }
    renameSync(medio, exe);
    return exe;
  }

  /** Busca y baja. Lo que falle sale como error */
  async preparar(): Promise<void> {
    const n = await this.buscar();
    this.o.apuntar(`Versiones: tengo ${this.o.version}, ${n ? `hay ${n.version}` : 'no hay ninguna más nueva'}`);
    if (!n) {
      this.lista = null;
      try { rmSync(this.dir, { recursive: true, force: true }); } catch { /* recién actualizada, el instalador aún está abierto: se borra la próxima vez */ }
      return this.avisar(null);
    }
    if (this.intentos(n.version) >= INTENTOS) {
      this.lista = null;
      this.o.apuntar(`La ${n.version} ya ha fallado ${INTENTOS} veces: no lo intento más sola`);
      return this.avisar({ version: n.version, sola: false });
    }
    await this.bajar(n);
    if (this.lista?.version !== n.version) this.o.apuntar(`Versión ${n.version} lista para instalarse`);
    this.lista = n;
    this.avisar({ version: n.version, sola: true });
  }
  /** Al abrirse y cada 6 horas; si algo falla, a los 10 minutos */
  empezar() {
    const vuelta = () => void this.preparar().then(() => 6 * HORA, (e: Error) => { this.o.apuntar(`No he podido actualizar: ${e.message}`); return HORA / 6; })
      .then(espera => { this.reloj = setTimeout(vuelta, espera); });
    vuelta();
  }
  parar() { clearTimeout(this.reloj); }

  private poner(n: Nueva, exe: string, reabrir: boolean) {
    if (suma(exe) !== n.sha256) throw Error('el instalador ha cambiado desde que se bajó');   // alguien lo ha tocado
    this.fallo(n.version);   // se apunta antes: si sale bien, la próxima vez ya no es más nueva
    // --updated: conserva los datos y no repone el icono del escritorio si lo has quitado
    (this.o.lanzar ?? instalador)(exe, ['/S', '--updated', ...(reabrir ? ['--force-run'] : [])]);
    this.o.apuntar(`Instalando la versión ${n.version}`);
  }
  /** Al cerrar la app. true si ha lanzado el instalador */
  instalarSola(apagando: boolean): boolean {
    const n = this.lista;
    this.lista = null;
    if (!n) return false;
    if (apagando) { this.o.apuntar('Windows se está apagando: la instalo otro día'); return false; }
    try { this.poner(n, join(this.dir, `Atomic-Player-Instalador-${n.version}.exe`), false); return true; }
    catch (e) { this.fallo(n.version); this.o.apuntar(`No se ha podido actualizar sola: ${(e as Error).message}`); return false; }
  }
  /** El botón «Actualizar»: la pone ya y vuelve a abrir la app */
  async instalarYa(): Promise<void> {
    try {
      const n = await this.buscar();
      if (!n) throw Error('ya no hay ninguna más nueva');
      this.poner(n, await this.bajar(n), true);
      this.lista = null;
    } catch (e) { this.o.apuntar(`No se ha podido actualizar: ${(e as Error).message}`); throw e; }
  }
}

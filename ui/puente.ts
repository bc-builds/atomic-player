import { aTexto } from '../logica/subtitulos';
import type { Aparato } from '../logica/tele';
import type { AppAtomic, AppId, EnLog, Ficha, Pista, Sub, Video } from '../logica/tipos';

// Lo que la interfaz le pide al aparato. En el ordenador responde Electron (src/preload.ts); en Android, Kotlin.
export interface Puente {
  biblioteca(): Promise<{ videos: Video[]; carpetas: string[]; permiso: boolean; /** Solo Android: si deja ver la música */ audios?: boolean }>;
  /** Lo que entra desde fuera: doble clic en Windows, «Abrir con» o «Compartir» en Android */
  abiertos(): Promise<Video[]>;
  alLlegar(f: () => void): void;
  elegir(): Promise<Video[]>;
  /** Prepara la foto y dice cuánto dura el vídeo. Después la foto está en /foto/id */
  miniatura(id: string): Promise<number>;
  mirar(id: string): Promise<Ficha>;
  sub(id: string, cual: string): Promise<string>;
  cargarSub(): Promise<Sub | null>;
  apps(): Promise<AppAtomic[]>;
  pasar(app: AppId, id: string | null, texto: string): Promise<string>;
  /** La versión nueva, si la hay. «sola»: ya está bajada y se pone al cerrar (solo ordenador) */
  novedad(): Promise<Novedad | null>;
  actualizar(url?: string): Promise<void>;
  /** Lo que se recuerda entre una vez y otra */
  leer(k: string): string | null;
  guardar(k: string, x: string): void;
  /** La tele: buscarlas, hablar con una y prepararle lo que va a coger */
  teles(): Promise<Aparato[]>;
  teleConectar(id: string): Promise<void>;
  teleMandar(ns: string, para: string, texto: string): Promise<void>;
  teleAlCerrar(ns: string, para: string, texto: string): Promise<void>;
  telePreparar(id: string, t: number, audio: number, como: number): Promise<ParaTele>;
  teleSubs(vtt: string): Promise<void>;
  teleSoltar(): Promise<void>;
  alDeLaTele(f: (m: { ns: string; de: string; texto: string } | null) => void): void;
  /** Solo ordenador */
  alHaberNovedad?(f: (n: Novedad | null) => void): void;
  registrar?(f: File): Promise<{ video?: Video; sub?: Sub }>;
  subsNuevos?(id: string): Promise<Sub[]>;
  anadirCarpeta?(): Promise<boolean>;
  quitarCarpeta?(c: string): Promise<void>;
  ensenar?(id: string): Promise<void>;
  enLog?(): Promise<EnLog[]>;
  parar?(): Promise<void>;
  modo?(m: Modo): Promise<void>;
  alCambiarModo?(f: (m: Modo) => void): void;
  /** Solo Android */
  pedirPermiso?(): Promise<boolean>;
  cine?: (orden: string, datos?: object) => void;
}
export interface ParaTele { directo: boolean; de: number; tipo: string; url: string; subs: string; foto: string; /** Solo Android: aquí se entera de lo que lleva dentro */ dur?: number; pistas?: { audios: Pista[]; subs: Pista[] } }
export interface Novedad { version: string; url?: string; sola?: boolean }
export type Modo = 'normal' | 'completa' | 'mini';
interface Kotlin { leer(k: string): string | null; guardar(k: string, x: string): void; pedir(n: number, que: string, datos: string): void; cine(orden: string, datos: string): void }
declare global { interface Window { Nativo?: Kotlin; ordenador?: Puente; responder?: unknown; llegan?: () => void; delaTele?: (m: never) => void } }

// el WebView de un Android sin actualizar no lo tiene
if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function (...x) { this.textContent = ''; this.append(...x); };

function android(k: Kotlin): Puente {
  const pendientes = new Map<number, { ok: (x: never) => void; mal: (e: Error) => void }>();
  let turno = 0;
  window.responder = (n: number, r: { datos?: never; error?: string }) => {
    const p = pendientes.get(n);
    pendientes.delete(n);
    if (r.error) p?.mal(Error(r.error)); else p?.ok(r.datos as never);
  };
  const pedir = <T>(que: string, datos: object = {}) => new Promise<T>((ok, mal) => {
    pendientes.set(++turno, { ok: ok as never, mal });
    k.pedir(turno, que, JSON.stringify(datos));
  });
  return {
    biblioteca: () => pedir('biblioteca'), abiertos: () => pedir('abiertos'), alLlegar: f => { window.llegan = f; }, elegir: () => pedir('elegir'),
    miniatura: async () => 0, mirar: id => pedir('mirar', { id }), sub: async (id, cual) => aTexto(Uint8Array.from(atob(await pedir<string>('sub', { id, cual })), c => c.charCodeAt(0))), cargarSub: () => pedir('cargarSub'),
    apps: () => pedir('apps'), pasar: (app, id, texto) => pedir('pasar', { app, id, texto }), novedad: () => pedir('novedad'), actualizar: url => pedir('actualizar', { url }),
    teles: () => pedir('teles'), teleConectar: id => pedir('teleConectar', { id }), teleMandar: (ns, para, texto) => pedir('teleMandar', { ns, para, texto }), teleAlCerrar: (ns, para, texto) => pedir('teleAlCerrar', { ns, para, texto }),
    telePreparar: (id, t, audio, como) => pedir('telePreparar', { id, t, audio, como }), teleSubs: vtt => pedir('teleSubs', { vtt }), teleSoltar: () => pedir('teleSoltar'), alDeLaTele: f => { window.delaTele = f; },
    leer: c => k.leer(c), guardar: (c, x) => k.guardar(c, x),
    pedirPermiso: () => pedir('pedirPermiso'), cine: (orden, datos = {}) => k.cine(orden, JSON.stringify(datos)),
  };
}
export const movil = !window.ordenador;
export const puente: Puente = window.ordenador ?? android(window.Nativo!);

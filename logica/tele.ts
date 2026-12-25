import type { Frase } from './subtitulos';

// Cómo se habla con un Chromecast. Aquí no hay red: quien conecta es src/tele.ts en el ordenador y Tele.kt en Android
export interface Aparato { id: string; nombre: string; modelo: string }
export const LATIDO = 'urn:x-cast:com.google.cast.tp.heartbeat', CONEXION = 'urn:x-cast:com.google.cast.tp.connection';
const RECEPTOR = 'urn:x-cast:com.google.cast.receiver', MEDIOS = 'urn:x-cast:com.google.cast.media';
const APP = 'CC1AD845';   // el reproductor que ya traen todos

/** Lo que se está mandando. «de»: en qué segundo del vídeo empieza lo que recibe la tele */
export interface Envio { url: string; tipo: string; directo: boolean; de: number; dur: number; titulo: string; foto: string; audio: boolean; desde: number; parado: boolean; subs?: string; tamano: number }
export interface EstadoTele { t: number; parado: boolean; cargando: boolean }
interface Media { mediaSessionId: number; playerState?: string; idleReason?: string; currentTime?: number; volume?: unknown }
export interface OyenteTele { estado(s: EstadoTele): void; volumen(x: number): void; fin(): void; falla(cargando: boolean): void; fuera(): void }

/** Una sesión con la tele: abre su reproductor, le pone cosas y se entera de lo que pasa */
export class Sesion {
  private pide = 0;
  private sitio = '';   // la dirección del reproductor dentro de la tele
  private sesion = '';
  private media = 0;
  private cargando = 0;   // la petición de carga que está en el aire
  private pendiente: Envio | null = null;
  private lista!: () => void;
  private mal!: (e: Error) => void;
  readonly abierta = new Promise<void>((ok, mal) => { this.lista = ok; this.mal = mal; });
  /** «adios» es lo que hay que mandarle a la tele si la app se cierra de golpe */
  constructor(private manda: (ns: string, para: string, texto: string) => void, private o: OyenteTele, private adios: (ns: string, para: string, texto: string) => void) {
    this.abierta.catch(() => {});
    this.enviar(CONEXION, 'receiver-0', { type: 'CONNECT' });
    this.enviar(RECEPTOR, 'receiver-0', { type: 'LAUNCH', appId: APP });
  }
  private enviar(ns: string, para: string, d: object) { const n = ++this.pide; this.manda(ns, para, JSON.stringify(ns === CONEXION ? d : { ...d, requestId: n })); return n; }
  private orden(d: object) { if (this.media) this.enviar(MEDIOS, this.sitio, { ...d, mediaSessionId: this.media }); }

  llega(ns: string, de: string, texto: string) {
    let d: any;
    try { d = JSON.parse(texto); } catch { return; }
    if (ns === RECEPTOR) this.receptor(d);
    else if (ns === MEDIOS && de === this.sitio) this.medios(d);
    else if (ns === CONEXION && d.type === 'CLOSE' && this.sitio && de === this.sitio) this.o.fuera();
  }
  private receptor(d: any) {
    if (d.type === 'LAUNCH_ERROR') return this.mal(Error('La tele no me deja poner nada.'));
    if (d.type !== 'RECEIVER_STATUS') return;
    const s = d.status ?? {}, app = s.applications?.find((a: any) => a.appId === APP);
    if (typeof s.volume?.level === 'number') this.o.volumen(s.volume.muted ? 0 : s.volume.level);
    if (!this.sitio) {
      if (!app?.transportId) return;
      this.sitio = app.transportId;
      this.sesion = app.sessionId;
      this.adios(RECEPTOR, 'receiver-0', JSON.stringify({ type: 'STOP', sessionId: this.sesion, requestId: 1e6 }));
      this.enviar(CONEXION, this.sitio, { type: 'CONNECT' });
      this.lista();
      if (this.pendiente) this.poner(this.pendiente);
    } else if (s.applications && app?.sessionId !== this.sesion || !s.applications) this.o.fuera();   // desde la propia tele han puesto otra cosa
  }
  private medios(d: any) {
    if (['LOAD_FAILED', 'LOAD_CANCELLED', 'INVALID_REQUEST', 'INVALID_PLAYER_STATE'].includes(d.type)) {
      if (this.cargando && d.requestId === this.cargando && d.type !== 'LOAD_CANCELLED') { this.cargando = 0; this.o.falla(true); }
      return;
    }
    if (d.type !== 'MEDIA_STATUS') return;
    // mientras carga lo nuevo siguen llegando noticias de lo viejo: no interesan
    if (this.cargando) { if (d.requestId !== this.cargando || !d.status?.length) return; this.cargando = 0; this.media = d.status[0].mediaSessionId; }
    const m: Media | undefined = d.status?.find((m: Media) => m.mediaSessionId === this.media);
    if (!m || !this.media) return;
    if (m.playerState === 'IDLE') {
      if (!m.idleReason) return;
      this.media = 0;
      if (m.idleReason === 'FINISHED') this.o.fin(); else if (m.idleReason === 'ERROR') this.o.falla(false); else if (m.idleReason === 'CANCELLED') this.o.fuera();
      return;
    }
    if (typeof m.currentTime === 'number') this.o.estado({ t: m.currentTime, parado: m.playerState === 'PAUSED', cargando: m.playerState === 'BUFFERING' || m.playerState === 'LOADING' });
  }

  poner(e: Envio) {
    if (!this.sitio) { this.pendiente = e; return; }
    this.pendiente = null;
    this.media = 0;
    this.cargando = this.enviar(MEDIOS, this.sitio, {
      type: 'LOAD', sessionId: this.sesion, autoplay: !e.parado, currentTime: e.directo ? e.desde : 0,   // en lo que se va convirtiendo no se puede saltar: ya empieza donde toca
      ...(e.subs && { activeTrackIds: [1] }),
      media: {
        contentId: e.url, contentType: e.tipo, streamType: 'BUFFERED', ...(e.dur && { duration: e.directo ? e.dur : e.dur - e.de }),
        metadata: { metadataType: e.audio ? 3 : 0, title: e.titulo, images: [{ url: e.foto }] },
        ...(e.subs && {
          tracks: [{ trackId: 1, type: 'TEXT', subtype: 'SUBTITLES', trackContentId: e.subs, trackContentType: 'text/vtt', name: 'Subtítulos', language: 'es' }],
          textTrackStyle: { backgroundColor: '#000000FF', foregroundColor: '#EDEDEDFF', edgeType: 'NONE', fontGenericFamily: 'MONOSPACED_SANS_SERIF', fontScale: e.tamano },
        }),
      },
    });
  }
  play() { this.orden({ type: 'PLAY' }); }
  pausa() { this.orden({ type: 'PAUSE' }); }
  ir(t: number) { this.orden({ type: 'SEEK', currentTime: t }); }
  velocidad(x: number) { this.orden({ type: 'SET_PLAYBACK_RATE', playbackRate: x }); }
  /** Que cuente por dónde va */
  preguntar() { if (this.media) this.enviar(MEDIOS, this.sitio, { type: 'GET_STATUS' }); }
  volumen(x: number) { this.enviar(RECEPTOR, 'receiver-0', { type: 'SET_VOLUME', volume: { level: x, muted: false } }); }
  /** Quita lo que hay puesto, sin irse */
  quitar() { this.orden({ type: 'STOP' }); this.media = this.cargando = 0; this.pendiente = null; }
  acabar() { if (this.sesion) this.enviar(RECEPTOR, 'receiver-0', { type: 'STOP', sessionId: this.sesion }); }
}

/** Los subtítulos como los quiere la tele, ya cuadrados. «de» es el segundo en que empieza lo que recibe */
export function aVtt(abajo: Frase[], arriba: Frase[], retraso: number, escala: number, de: number): string {
  const hora = (s: number) => { const ms = Math.round(s * 1000), n = (x: number, k = 2) => String(x).padStart(k, '0'); return `${n(Math.floor(ms / 3600000))}:${n(Math.floor(ms / 60000) % 60)}:${n(Math.floor(ms / 1000) % 60)}.${n(ms % 1000, 3)}`; };
  const limpio = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n{2,}/g, '\n');
  const una = (sitio: string) => (f: Frase) => ({ a: f.a * escala + retraso - de, de: Math.max(0, f.de * escala + retraso - de), texto: limpio(f.texto), sitio });
  return 'WEBVTT\n\n' + [...abajo.map(una('')), ...arriba.map(una(' line:0'))].filter(f => f.a > f.de).sort((x, y) => x.de - y.de).map(f => `${hora(f.de)} --> ${hora(f.a)}${f.sitio}\n${f.texto}\n`).join('\n');
}

// ---- los mensajes: protobuf, con los seis campos que se usan ----
export interface Mensaje { ns: string; de: string; para: string; texto: string }
export function empaquetar(m: Mensaje): Uint8Array {
  const s: number[] = [8, 0];
  const largo = (n: number) => { while (n > 127) { s.push(n & 127 | 128); n >>>= 7; } s.push(n); };
  const texto = (campo: number, t: string) => { const b = new TextEncoder().encode(t); s.push(campo << 3 | 2); largo(b.length); for (const x of b) s.push(x); };
  texto(2, m.de); texto(3, m.para); texto(4, m.ns);
  s.push(40, 0);
  texto(6, m.texto);
  const r = new Uint8Array(s.length + 4);
  new DataView(r.buffer).setUint32(0, s.length);
  r.set(s, 4);
  return r;
}
/** Junta lo que llega por la red y suelta los mensajes enteros */
export class Desempaqueta {
  private b = new Uint8Array(0);
  meter(x: Uint8Array): Mensaje[] {
    const j = new Uint8Array(this.b.length + x.length), salen: Mensaje[] = [];
    j.set(this.b); j.set(x, this.b.length);
    let p = 0;
    while (j.length - p >= 4) {
      const n = new DataView(j.buffer).getUint32(p);
      if (n > 1 << 20) throw Error('mensaje demasiado grande');
      if (j.length - p - 4 < n) break;
      salen.push(leer(j.subarray(p + 4, p + 4 + n)));
      p += 4 + n;
    }
    this.b = j.slice(p);
    return salen;
  }
}
function leer(b: Uint8Array): Mensaje {
  const c: Record<number, string> = {};
  let p = 0;
  const largo = () => { let r = 0, k = 0, x; do { x = b[p++]; r += (x & 127) * 2 ** k; k += 7; } while (x & 128 && p < b.length); return r; };
  while (p < b.length) {
    const k = largo();
    if ((k & 7) === 0) largo();
    else if ((k & 7) === 2) { const n = largo(); if (k >> 3 !== 7) c[k >> 3] = new TextDecoder().decode(b.subarray(p, p + n)); p += n; } else throw Error('mensaje raro');
  }
  return { de: c[2] ?? '', para: c[3] ?? '', ns: c[4] ?? '', texto: c[6] ?? '' };
}

// ---- encontrarlos en la wifi: mDNS. En Android lo hace el sistema ----
const SERVICIO = ['_googlecast', '_tcp', 'local'];
export function pregunta(): Uint8Array {
  const s = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  for (const x of SERVICIO) { s.push(x.length); for (const c of x) s.push(c.charCodeAt(0)); }
  s.push(0, 0, 12, 0, 1);
  return Uint8Array.from(s);
}
/** De lo que contesta uno: su nombre y dónde está. «quien», la dirección de la que ha llegado, por si no la dice */
export function respuesta(b: Uint8Array, quien: string): (Aparato & { ip: string; puerto: number })[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), deco = new TextDecoder();
  const nombre = (p: number): [string, number] => {
    const partes: string[] = [];
    let fin = -1;
    for (let vueltas = 0; vueltas < 64; vueltas++) {
      const n = v.getUint8(p++);
      if (!n) break;
      if (n >= 192) { if (fin < 0) fin = p + 1; p = (n & 63) << 8 | v.getUint8(p); continue; }
      partes.push(deco.decode(b.subarray(p, p + n)));
      p += n;
    }
    return [partes.join('.'), fin < 0 ? p : fin];
  };
  try {
    if (!(v.getUint8(2) & 128)) return [];
    let p = 12;
    for (let i = v.getUint16(4); i > 0; i--) p = nombre(p)[1] + 4;
    const srv = new Map<string, { puerto: number; donde: string }>(), txt = new Map<string, Record<string, string>>(), ips = new Map<string, string>();
    for (let i = v.getUint16(6) + v.getUint16(8) + v.getUint16(10); i > 0; i--) {
      const [n, q] = nombre(p), tipo = v.getUint16(q), largo = v.getUint16(q + 8), d = q + 10;
      if (tipo === 33) srv.set(n, { puerto: v.getUint16(d + 4), donde: nombre(d + 6)[0] });
      if (tipo === 1 && largo === 4) ips.set(n, [...b.subarray(d, d + 4)].join('.'));
      if (tipo === 16) { const t: Record<string, string> = {}; for (let k = d; k < d + largo;) { const l = b[k], x = deco.decode(b.subarray(k + 1, k + 1 + l)), e = x.indexOf('='); if (e > 0) t[x.slice(0, e)] = x.slice(e + 1); k += l + 1; } txt.set(n, t); }
      p = d + largo;
    }
    return [...srv].filter(([n]) => n.endsWith('.' + SERVICIO.join('.'))).map(([n, s]) => { const t = txt.get(n) ?? {}; return { id: t.id || n, nombre: t.fn || n.split('.')[0], modelo: t.md ?? '', ip: ips.get(s.donde) ?? quien, puerto: s.puerto }; });
  } catch { return []; }   // hay de todo por las redes
}

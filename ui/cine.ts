import { esAudio, idioma, nombreDe, nombreIdioma } from '../logica/nombres';
import type { Ficha, Pista, Sub, Video } from '../logica/tipos';
import { sinImagen } from './memoria';
import { puente } from './puente';
import { filtrar, type Sonido } from './sonido';

/** Quien pone la imagen. En el ordenador, un <video>; en Android, ExoPlayer por detrás de la página */
export interface Cine {
  abrir(v: Video, f: Ficha, desde: number, audio: number): void;
  play(): void; pausa(): void; ir(t: number): void;
  velocidad(x: number): void; volumen(x: number): void; audio(n: number): void;
  /** Los subtítulos de dentro que lee el propio motor (solo Android). null para quitarlos */
  dentro?(n: number | null): void;
  /** Voces claras o modo noche */
  sonido(m: Sonido): void;
  /** Decibelios de más o de menos para que todas las canciones suenen igual. «ya»: de golpe, porque aún no suena */
  ganancia(db: number, ya: boolean): void;
  /** Dónde cabe la imagen, en partes de la pantalla. En el ordenador lo hace el estilo */
  hueco?(h: { arriba: number; abajo: number; derecha: number }): void;
  /** Llenar la pantalla aunque se corte un poco, brillo y volumen: los gestos del móvil */
  llenar?(si: boolean): void;
  /** De un videoclip, solo el sonido */
  caratula?(si: boolean): void;
  nivel?(que: 'brillo' | 'volumen', cuanto: number, empieza: boolean): void;
  cerrar(): void;
  readonly t: number; readonly dur: number; readonly parado: boolean; readonly cargando: boolean;
}
export interface Oyente {
  cambia(): void; fin(): void; error(texto: string): void;
  pistas?(p: { audios: Pista[]; subs: Sub[] }): void;
  letra?(texto: string): void;
  /** Lo piden los cascos o el aviso del móvil */
  siguiente?(): void;
  anterior?(): void;
  dice?(texto: string): void;
  /** Los botones del aviso mientras se ve en la tele */
  mando?(que: 'play' | 'pausa' | 'ir' | 'volumen', cuanto: number): void;
}
/** Lo que cuenta Android de las pistas, como lo quiere la interfaz */
export function lasPistas({ audios, subs }: { audios: Pista[]; subs: Pista[] }): { audios: Pista[]; subs: Sub[] } {
  const suyo = (p: Pista) => ({ ...p, idioma: idioma(p.idioma) });
  return { audios: audios.map(suyo), subs: subs.map(suyo).map(p => ({ id: 'dentro:' + p.n, idioma: p.idioma, nombre: p.titulo || (p.idioma ? nombreIdioma(p.idioma) : `Pista ${p.n + 1}`) })) };
}
const dormir = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Mete en el <video> lo que ffmpeg va convirtiendo. Va a su ritmo: unos segundos por delante y sin guardar lo ya visto */
class Flujo {
  private ms = new MediaSource();
  private sb: SourceBuffer | null = null;
  private turno = 0;
  private corta: AbortController | null = null;
  private url = URL.createObjectURL(this.ms);
  private abierto = new Promise<void>(ok => this.ms.addEventListener('sourceopen', () => ok(), { once: true }));
  constructor(private v: HTMLVideoElement, private id: string, public audio: number, private dur: number, private sinCopia: boolean, private falla: () => void) { v.src = this.url; }

  private quieto = () => new Promise<void>(ok => { if (!this.sb?.updating) ok(); else this.sb.addEventListener('updateend', () => ok(), { once: true }); });
  tiene(t: number) { const b = this.v.buffered; for (let i = 0; i < b.length; i++) if (b.start(i) <= t + .05 && b.end(i) > t + .3) return true; return false; }
  private quedan() { const b = this.v.buffered, t = this.v.currentTime; for (let i = 0; i < b.length; i++) if (b.start(i) <= t + .5 && b.end(i) > t) return b.end(i) - t; return 0; }

  async desde(t: number) {
    const n = ++this.turno, vale = () => n === this.turno;
    this.corta?.abort();
    const corta = this.corta = new AbortController();
    try {
      await this.abierto;
      if (this.sb) {
        await this.quieto();
        if (!vale()) return;
        if (this.ms.readyState === 'open') this.sb.abort();
        if (this.v.buffered.length) { this.sb.remove(0, Infinity); await this.quieto(); }
        if (!vale()) return;
      }
      // un poco antes, para que el sonido no empiece tarde. Los primeros segundos, desde el principio del archivo
      const r = await fetch(`/flujo/${this.id}?t=${t < 3 ? 0 : (t - .7).toFixed(2)}&a=${this.audio}${this.sinCopia ? '&c=0' : ''}`, { signal: corta.signal });
      const lector = r.body!.getReader();
      let cabeza = new Uint8Array(0), metido = false;
      for (;;) {
        while (vale() && metido && this.quedan() > 40) await dormir(300);
        const { value, done } = await lector.read();
        if (!vale()) return;
        if (done) break;
        let trozo = value;
        if (!this.sb) {   // el principio dice qué códecs lleva
          const j = new Uint8Array(cabeza.length + trozo.length);
          j.set(cabeza); j.set(trozo, cabeza.length);
          cabeza = trozo = j;
          const tipo = codecs(j);
          if (!tipo) continue;
          this.sb = this.ms.addSourceBuffer(tipo);
          if (this.dur) this.ms.duration = this.dur;
        }
        await this.meter(trozo, vale);
        metido = true;
      }
      if (!metido) return this.falla();
      await this.quieto();
      if (vale() && this.ms.readyState === 'open') this.ms.endOfStream();
    } catch (e) {
      if (vale() && (e as Error).name !== 'AbortError') { console.error(e); this.falla(); }
    }
  }
  private async meter(x: Uint8Array, vale: () => boolean) {
    for (;;) {
      await this.quieto();
      if (!vale()) return;
      try { this.sb!.appendBuffer(x as BufferSource); await this.quieto(); break; } catch (e) {
        if ((e as Error).name !== 'QuotaExceededError') throw e;
        await this.olvidar(5);   // lleno: se suelta lo visto y se espera
        await dormir(500);
      }
    }
    await this.olvidar(60);
  }
  private async olvidar(margen: number) {
    const b = this.v.buffered, hasta = this.v.currentTime - margen;
    if (b.length && hasta - b.start(0) > 10) { this.sb!.remove(0, hasta); await this.quieto(); }
  }
  cerrar() { this.turno++; this.corta?.abort(); URL.revokeObjectURL(this.url); }
}
/** Lee de la cabecera del mp4 el perfil de H.264, que MediaSource exige. null si aún no ha llegado entera */
function codecs(b: Uint8Array): string | null {
  const busca = (s: string) => { const c = [...s].map(x => x.charCodeAt(0)); for (let i = 0; i < b.length - 12; i++) if (c.every((x, j) => b[i + j] === x)) return i; return -1; };
  const avc = busca('avcC');
  if (busca('moof') < 0) return null;
  if (avc < 0) return busca('mp4a') < 0 ? null : 'audio/mp4; codecs="mp4a.40.2"';
  const h = [5, 6, 7].map(i => b[avc + i].toString(16).padStart(2, '0')).join('');
  return `video/mp4; codecs="avc1.${h}${busca('mp4a') < 0 ? '' : ',mp4a.40.2'}"`;
}

export class CinePc implements Cine {
  private flujo: Flujo | null = null;
  private x: { v: Video; f: Ficha } | null = null;
  private aviso?: ReturnType<typeof setTimeout>;
  private intentos = 0;
  constructor(private e: HTMLVideoElement, private o: Oyente) {
    for (const q of ['play', 'pause', 'timeupdate', 'durationchange', 'waiting', 'playing', 'seeking', 'seeked', 'volumechange']) e.addEventListener(q, () => o.cambia());
    e.addEventListener('ended', () => o.fin());
    // con un códec de imagen que no tiene, Chromium pone solo el sonido y no se queja
    e.addEventListener('loadedmetadata', () => { if (this.x && !this.flujo && !e.videoWidth && !esAudio(this.x.v)) this.rescatar(); });
    e.addEventListener('error', () => { if (this.x && e.error) this.rescatar(); });
  }
  get t() { return this.e.currentTime; }
  get dur() { return this.x?.f.dur || (Number.isFinite(this.e.duration) ? this.e.duration : 0); }
  get parado() { return this.e.paused; }
  get cargando() { return !!this.x && (this.e.readyState < 3 || this.e.seeking) && !this.e.ended; }

  abrir(v: Video, f: Ficha, desde: number, audio: number) {
    this.cerrar();
    this.x = { v, f };
    this.intentos = 0;
    if (f.directo && !audio) {
      this.e.src = '/video/' + v.id;
      this.e.currentTime = desde;
    } else this.convertir(desde, audio);
    this.play();
  }
  private convertir(desde: number, audio: number) {
    const { v, f } = this.x!, sinCopia = this.intentos > 1;
    this.flujo?.cerrar();
    this.flujo = new Flujo(this.e, v.id, audio, f.dur, sinCopia, () => this.rescatar());
    this.e.currentTime = desde;
    void this.flujo.desde(desde);
  }
  /** No va: primero se prueba a convertirlo y, si tampoco, recomprimiendo también la imagen */
  private rescatar() {
    const t = this.e.currentTime, a = this.flujo?.audio ?? 0, sonaba = !this.e.paused || !this.flujo;
    this.intentos = this.flujo ? Math.max(2, this.intentos + 1) : 1;
    if (this.intentos > 2) { this.o.error(`No puedo con este ${esAudio(this.x!.v) ? 'audio' : 'vídeo'}. Puede que esté dañado.`); return; }
    this.convertir(t, a);
    if (sonaba) this.play();
  }
  play() { void this.e.play().catch(() => {}); }
  pausa() { this.e.pause(); }
  ir(t: number) {
    t = Math.max(0, Math.min(t, (this.dur || Infinity) - .2));
    const f = this.flujo;
    this.e.currentTime = t;
    if (!f) return;
    clearTimeout(this.aviso);
    if (!f.tiene(t)) this.aviso = setTimeout(() => void f.desde(t), 150);   // arrastrando la barra pasan muchos seguidos
  }
  velocidad(x: number) { this.e.defaultPlaybackRate = this.e.playbackRate = x; }
  volumen(x: number) { this.cuanto = x; const v = x * this.gana; if (this.salida) this.salida.gain.value = v; else this.e.volume = Math.min(1, v); }
  ganancia(db: number, ya: boolean) {
    this.gana = 10 ** (db / 20);
    if (this.gana > 1 && !this.c) { this.montar(); this.sonido(''); }
    if (this.salida && !ya) this.salida.gain.setTargetAtTime(this.cuanto * this.gana, this.c!.currentTime, .4); else { this.salida?.gain.cancelScheduledValues(0); this.volumen(this.cuanto); }
  }
  private cuanto = 1;
  private gana = 1;
  private c?: AudioContext;
  private entrada?: AudioNode;
  private salida?: GainNode;
  private soltar?: () => void;
  sonido(m: Sonido) {
    if (!m && !this.c) return;   // mientras nadie lo pida, el sonido va directo
    if (!this.c) this.montar();
    this.volumen(this.cuanto);
    this.soltar?.();
    this.soltar = filtrar(this.c!, this.entrada!, this.salida!, m);
    void this.c!.resume();
  }
  private montar() {
    this.c = new AudioContext();
    this.entrada = this.c.createMediaElementSource(this.e);
    this.salida = this.c.createGain();
    this.salida.connect(this.c.destination);
    this.e.volume = 1;   // el volumen, al final: si no, bajito no habría nada que igualar
  }
  audio(n: number) { const t = this.t, sonaba = !this.parado; this.intentos = 0; if (!n && this.x!.f.directo) { this.flujo?.cerrar(); this.flujo = null; void puente.parar!(); this.e.src = '/video/' + this.x!.v.id; this.e.currentTime = t; } else this.convertir(t, n); if (sonaba) this.play(); }
  cerrar() {
    clearTimeout(this.aviso);
    this.x = null;
    this.flujo?.cerrar();
    this.flujo = null;
    this.e.removeAttribute('src');
    this.e.load();
    void puente.parar!();
  }
}

interface Estado { t: number; dur: number; parado: boolean; cargando: boolean }
export class CineMovil implements Cine {
  private s: Estado = { t: 0, dur: 0, parado: true, cargando: true };
  private cuando = 0;
  private x = 1;
  constructor(o: Oyente) {
    // la llama Kotlin
    (window as unknown as { delCine: unknown }).delCine = (que: string, d: never) => {
      if (que === 'estado') { this.s = d; this.cuando = performance.now(); o.cambia(); }
      else if (que === 'fin') o.fin();
      else if (que === 'error') o.error(d);
      else if (que === 'pistas') o.pistas!(lasPistas(d));
      else if (que === 'mando') o.mando!((d as { que: 'play' }).que, (d as { x: number }).x);
      else if (que === 'letra') o.letra!(d);
      else if (que === 'siguiente') o.siguiente!();
      else if (que === 'anterior') o.anterior!();
      else if (que === 'dice') o.dice!(d);
    };
  }
  /** Kotlin lo cuenta cuatro veces por segundo; entre medias se calcula */
  get t() { return this.s.parado || this.s.cargando ? this.s.t : Math.min(this.s.t + (performance.now() - this.cuando) / 1000 * this.x, this.s.dur || Infinity); }
  get dur() { return this.s.dur; }
  get parado() { return this.s.parado; }
  get cargando() { return this.s.cargando; }
  abrir(v: Video, f: Ficha, desde: number, audio: number) { this.s = { t: desde, dur: f.dur, parado: false, cargando: true }; puente.cine!('abrir', { id: v.id, desde, audio, titulo: nombreDe(v), sonido: sinImagen(v) }); }
  play() { puente.cine!('play'); }
  pausa() { puente.cine!('pausa'); }
  ir(t: number) { t = Math.max(0, Math.min(t, (this.dur || Infinity) - .2)); this.s = { ...this.s, t }; this.cuando = performance.now(); puente.cine!('ir', { t }); }
  velocidad(x: number) { this.x = x; puente.cine!('velocidad', { x }); }
  volumen() { /* los botones del móvil */ }
  sonido(m: Sonido) { puente.cine!('sonido', { m }); }
  ganancia(db: number, ya: boolean) { puente.cine!('ganancia', { db, ya }); }
  hueco(h: object) { puente.cine!('hueco', h); }
  caratula(si: boolean) { puente.cine!('caratula', { si }); }
  llenar(si: boolean) { puente.cine!('llenar', { si }); }
  nivel(que: string, cuanto: number, empieza: boolean) { puente.cine!(que, { cuanto, empieza }); }
  audio(n: number) { puente.cine!('audio', { n }); }
  dentro(n: number | null) { puente.cine!('dentro', { n: n ?? -1 }); }
  cerrar() { puente.cine!('cerrar'); }
}

import { esAudio, nombreDe } from '../logica/nombres';
import type { Frase } from '../logica/subtitulos';
import { aVtt, Sesion, type Aparato, type EstadoTele } from '../logica/tele';
import type { Ficha, Video } from '../logica/tipos';
import { lasPistas, type Cine, type Oyente } from './cine';
import { gustos } from './memoria';
import { movil, puente } from './puente';

interface Letras { abajo: Frase[]; arriba: Frase[]; retraso: number; escala: number; tamano: string }
const NADA: Letras = { abajo: [], arriba: [], retraso: 0, escala: 1, tamano: 'normal' };
const TAMANOS: Record<string, number> = { pequena: .8, normal: 1, grande: 1.4 };
/** La tele haciendo de reproductor: los mandos se quedan aquí y la imagen sale allí */
export class CineTele implements Cine {
  nombre = '';
  nivelVol = 1;
  private sesion: Sesion | null = null;
  private x: { v: Video; f: Ficha; audio: number } | null = null;
  private s: EstadoTele = { t: 0, parado: true, cargando: false };
  private cuando = 0;
  private vel = 1;
  private duran = 0;
  private de = 0;
  private directo = false;
  private como = 0;   // 0 tal cual, 1 cambiándole la caja, 2 entero (solo ordenador)
  private viva = false;   // hay algo puesto: si no, hay que volver a cargarlo
  private recien = false;
  private preparando = false;   // lo que diga la tele es de lo de antes
  private visto = false;   // la tele ha llegado a pedir algo
  private desde = 0;
  private salto = { t: 0, hasta: 0 };
  private turno = 0;
  private reloj?: ReturnType<typeof setTimeout>;
  private l = NADA;
  private puestas = NADA;
  constructor(private o: Oyente, private pinta: () => void, private fuera: () => void) {
    puente.alDeLaTele(m => {
      if (!m) { if (this.sesion) this.caer(); }
      else if (m.ns === 'visto') this.visto = true;
      else this.sesion?.llega(m.ns, m.de, m.texto);
    });
    setInterval(() => { if (this.viva && !this.s.parado) this.sesion?.preguntar(); }, 5000);
  }
  get conectada() { return !!this.sesion; }
  async conectar(a: Aparato) {
    await puente.teleConectar(a.id);
    this.nombre = a.nombre;
    const s = this.sesion = new Sesion((ns, para, t) => void puente.teleMandar(ns, para, t), {
      estado: e => this.llega(e),
      volumen: v => { this.nivelVol = v; this.pinta(); },
      fin: () => { if (this.preparando) return; this.viva = false; if (!this.directo && this.dur - this.t > 15) return this.falla(false); this.s = { t: this.dur, parado: true, cargando: false }; this.o.cambia(); this.avisar(); this.o.fin(); },
      falla: c => this.falla(c),
      fuera: () => this.caer(),
    }, (ns, para, t) => void puente.teleAlCerrar(ns, para, t));
    let tarde: ReturnType<typeof setTimeout> | undefined;
    try { await Promise.race([s.abierta, new Promise((_, mal) => { tarde = setTimeout(() => mal(Error('La tele no contesta. Prueba otra vez.')), 20000); })]); } catch (e) { this.sesion = null; void puente.teleSoltar(); throw e; } finally { clearTimeout(tarde); }
    if (this.sesion !== s) throw Error('Se ha cortado la conexión con la tele.');
  }
  soltar() { this.sesion?.acabar(); this.sesion = null; this.cerrar(); void puente.teleSoltar(); }
  private caer() { this.sesion = null; void puente.teleSoltar(); this.fuera(); this.cerrar(); }

  get t() { return this.s.parado || this.s.cargando ? this.s.t : Math.min(this.s.t + (performance.now() - this.cuando) / 1000 * this.vel, this.dur || Infinity); }
  get dur() { return this.x?.f.dur || this.duran || this.x?.v.dur || 0; }
  get parado() { return this.s.parado; }
  get cargando() { return this.s.cargando; }
  private pon(s: Partial<EstadoTele>) { this.s = { t: this.t, parado: this.s.parado, cargando: this.s.cargando, ...s }; this.cuando = performance.now(); this.o.cambia(); }

  abrir(v: Video, f: Ficha, desde: number, audio: number) {
    this.x = { v, f, audio };
    this.como = 0;
    this.duran = 0;
    this.l = this.puestas = NADA;
    this.pon({ t: desde, parado: false, cargando: true });
    this.cargar(400);   // un momento, por si llegan los subtítulos: ponerlos después es volver a empezar
    this.avisar();
  }
  private cargar(espera = 150) {
    const n = ++this.turno;
    this.viva = false;
    this.preparando = true;
    clearTimeout(this.reloj);
    this.pon({ cargando: true });
    this.reloj = setTimeout(() => void (async () => {
      const { v, f, audio } = this.x!, t = this.s.t, vale = () => n === this.turno && this.sesion;
      try {
        const p = await puente.telePreparar(v.id, t, audio, this.como);
        if (!vale()) return;
        this.de = p.directo ? 0 : p.de;
        if (!p.directo) this.pon({ t: p.de });
        this.directo = p.directo;
        if (p.dur) this.duran = p.dur;
        if (p.pistas && !f.audios.length) { this.o.pistas!(lasPistas(p.pistas)); f.audios = p.pistas.audios; }
        const l = this.puestas = this.l, hay = l.abajo.length + l.arriba.length > 0;
        if (hay) await puente.teleSubs(aVtt(l.abajo, l.arriba, l.retraso, l.escala, this.de));
        if (!vale()) return;
        this.visto = false;
        this.recien = true;
        this.preparando = false;
        this.desde = this.s.t;
        this.sesion!.poner({ url: p.url, tipo: p.tipo, directo: p.directo, de: this.de, dur: this.dur, titulo: nombreDe(v), foto: p.foto, audio: esAudio(v), desde: t, parado: this.s.parado, tamano: TAMANOS[l.tamano], ...(hay && { subs: p.subs }) });
      } catch (e) { if (vale()) { this.pon({ parado: true, cargando: false }); this.o.error((e as Error).message); } }
    })(), espera);
  }
  private llega(e: EstadoTele) {
    if (!this.x || this.preparando) return;
    this.viva = true;
    const t = e.t + this.de;
    if (this.recien) {
      this.recien = false;
      if (this.s.parado && !e.parado) { this.sesion!.pausa(); e.parado = true; }   // lo has parado mientras cargaba
      if (this.vel !== 1) this.sesion!.velocidad(this.vel);
    }
    if (performance.now() < this.salto.hasta && Math.abs(t - this.salto.t) > 3) return;   // aún cuenta lo de antes de saltar
    const antes = this.s.parado;
    this.pon({ ...e, t: e.cargando && !e.t ? Math.max(t, this.s.t) : t });
    if (antes !== e.parado) this.avisar();
  }
  /** No va. Se prueba de otra manera, y si no queda ninguna se dice */
  private falla(cargando: boolean) {
    if (!this.x || this.preparando) return;
    const t = this.t, iba = !cargando && t - this.desde > 20;
    this.viva = false;
    if (!this.visto) {
      this.pon({ parado: true, cargando: false });
      return this.o.error(movil ? 'La tele no llega a este móvil. Mira que estén en la misma wifi.' : 'La tele no llega a este ordenador. Si Windows te pregunta, dale a Permitir, y mira que estén en la misma wifi.');
    }
    if (!iba) this.como = this.directo ? 1 : this.como + 1 < (movil ? 2 : 3) ? Math.max(1, this.como) + 1 : 9;
    if (this.como > (movil ? 1 : 2)) { this.como = 0; this.pon({ parado: true, cargando: false }); return this.o.error(`La tele no puede con este ${esAudio(this.x.v) ? 'audio' : 'vídeo'}.${movil ? ' Pásalo por Atomic Convert o ponlo desde el ordenador.' : ''}`); }
    this.pon({ t });
    this.cargar();
  }
  /** Los subtítulos van con el vídeo: si cambian, hay que volver a mandarlo por donde iba */
  letras(abajo: Frase[], arriba: Frase[], retraso: number, escala: number) {
    const l = { abajo, arriba, retraso, escala, tamano: gustos.letra }, igual = (a: Letras) => a.abajo === l.abajo && a.arriba === l.arriba && (!l.abajo.length && !l.arriba.length || a.retraso === l.retraso && a.escala === l.escala && a.tamano === l.tamano);
    if (!this.x || igual(this.l) || (!abajo.length && !this.l.abajo.length && !arriba.length && !this.l.arriba.length)) return;
    this.l = l;
    if (igual(this.puestas) && this.viva) return;
    if (this.viva || this.recien) this.cargar(900);
  }
  play() { if (!this.x) return; if (this.viva) this.sesion?.play(); this.pon({ parado: false }); if (!this.viva && !this.s.cargando) this.cargar(); this.avisar(); }
  pausa() { if (this.viva) this.sesion?.pausa(); this.pon({ parado: true }); this.avisar(); }
  ir(t: number) {
    t = Math.max(0, Math.min(t, (this.dur || Infinity) - .2));
    if (this.directo && this.viva) { this.salto = { t, hasta: performance.now() + 1500 }; this.sesion?.ir(t); this.pon({ t }); return; }
    if (!this.viva && !this.s.cargando) this.s.parado = false;   // ya había acabado
    this.pon({ t });
    this.cargar(300);
  }
  velocidad(x: number) { this.pon({}); this.vel = x; if (this.viva) this.sesion?.velocidad(x); }
  volumen(x: number) { this.nivelVol = x; this.sesion?.volumen(x); this.pinta(); }
  private partia = 0;
  nivel(que: string, cuanto: number, empieza: boolean) {
    if (que !== 'volumen') return;
    if (empieza) this.partia = this.nivelVol;
    const v = Math.round(Math.max(0, Math.min(1, this.partia + cuanto)) * 50) / 50;
    if (v !== this.nivelVol) this.volumen(v);
    this.o.dice?.(`Volumen de la tele ${Math.round(v * 100)}`);
  }
  audio(n: number) { this.x!.audio = n; this.como = 0; this.pon({ t: this.t }); this.cargar(); }
  sonido() { /* en la tele no se puede tocar */ }
  ganancia() { /* tampoco */ }
  cerrar() { this.turno++; clearTimeout(this.reloj); this.x = null; this.viva = this.recien = this.preparando = false; this.sesion?.quitar(); this.s = { t: 0, parado: true, cargando: false }; this.avisar(); }
  /** Para el aviso y los botones de volumen del móvil */
  private avisar() { puente.cine?.('tele', this.sesion ? { nombre: this.nombre, titulo: this.x ? nombreDe(this.x.v) : '', t: this.t, dur: this.dur, parado: this.s.parado } : {}); }
}

import { hora, normal } from '../logica/nombres';
import { enEl, ultima, type Frase } from '../logica/subtitulos';
import { $, crear } from './dom';

/** Lo que la lista necesita del vídeo. Los tiempos son los de los subtítulos, ya con el retraso descontado */
interface Mando { t(): number; ir(t: number): void; play(): void; pausa(): void; parado(): boolean }

/** Todas las frases a un lado: buscar, saltar a una, repetirla o parar tras cada una */
export class Frases {
  private l: Frase[] = [];
  private filas: HTMLElement[] = [];
  private va = -1;
  private repite: Frase | null = null;
  private vuelto = 0;   // cuándo se volvió a empezar la que se repite
  private para = false;
  private parada: Frase | null = null;
  private tocada = 0;   // si la estás moviendo tú, no se mueve sola
  private e = $('frases');
  private lista = this.e.querySelector<HTMLElement>('.todas')!;
  private busca = this.e.querySelector('input')!;
  private dice = this.e.querySelector('p')!;
  private bRepite = this.e.querySelector<HTMLElement>('[data-hace=repite]')!;
  private bPara = this.e.querySelector<HTMLElement>('[data-hace=para]')!;

  constructor(private m: Mando) {
    this.lista.onclick = e => {
      const f = this.l[Number((e.target as HTMLElement).closest<HTMLElement>('button')?.dataset.i ?? -1)];
      if (f) this.a(f);
    };
    for (const q of ['wheel', 'touchmove', 'pointerdown']) this.lista.addEventListener(q, () => { this.tocada = Date.now(); }, { passive: true });
    this.busca.oninput = () => this.filtrar();
    this.busca.onkeydown = e => {   // Intro va a la primera que salga
      if (e.key !== 'Enter') return;
      const f = this.l[this.filas.findIndex(x => !x.hidden)];
      this.busca.blur();
      if (f && this.busca.value) this.a(f);
    };
    const cine = this.e.parentElement!;
    this.busca.onfocus = () => cine.classList.add('buscando');
    this.busca.onblur = () => setTimeout(() => { if (document.activeElement !== this.busca) cine.classList.remove('buscando'); }, 300);   // que no se mueva todo mientras tocas una
    this.bRepite.onclick = () => this.repetir(!this.repite);
    this.bPara.onclick = () => { this.para = !this.para; this.parada = null; this.marcar(); };
  }
  get abierta() { return !this.e.hidden; }
  abrir(si: boolean) { if (!si) this.busca.blur(); this.e.hidden = !si; this.va = -1; if (si) this.tocada = 0; }
  /** Vídeo nuevo: fuera todo lo del otro */
  limpiar() { this.repite = this.parada = null; this.para = false; this.busca.value = ''; this.marcar(); this.poner([], [], ''); }
  avisar(texto: string) { this.dice.textContent = texto; this.dice.hidden = !texto; }
  get hay() { return this.l.length > 0; }

  poner(l: Frase[], otras: Frase[], aviso: string) {
    this.l = l;
    this.repite = null;
    this.va = -1;
    this.marcar();
    this.avisar(aviso);
    this.filas = l.map((f, i) => {
      const b = crear('button'), s = crear('span', '', f.texto);
      b.type = 'button';
      b.dataset.i = String(i);
      b.append(crear('time', '', hora(f.de)), s);
      const otra = enEl(otras, (f.de + f.a) / 2);
      if (otra) s.append(' ', crear('small', '', otra));
      return b;
    });
    this.lista.replaceChildren(...this.filas);
    this.filtrar();
  }
  private filtrar() {
    const q = normal(this.busca.value);
    let n = 0;
    for (const f of this.filas) { f.hidden = !!q && !normal(f.lastElementChild!.textContent!).includes(q); if (!f.hidden) n++; }
    if (this.l.length) this.avisar(n ? '' : 'Nadie dice eso.');
    this.tocada = 0;
    this.va = -1;
  }
  private marcar() {
    this.bRepite.setAttribute('aria-pressed', String(!!this.repite));
    this.bPara.setAttribute('aria-pressed', String(this.para));
  }
  private a(f: Frase) {
    if (this.repite) this.repite = f;
    this.parada = null;
    this.vuelto = Date.now();
    this.m.ir(f.de);
    this.m.play();
  }
  /** La que suena; en un silencio, la última que ha sonado */
  private suena() { return this.l[Math.max(0, ultima(this.l, this.m.t()))]; }
  otraVez() { const f = this.suena(); if (f) this.a(f); }
  repetir(si: boolean) { this.repite = si ? this.suena() ?? null : null; this.marcar(); if (this.repite) this.a(this.repite); }
  mover(cuanto: 1 | -1) {
    const t = this.m.t(), i = ultima(this.l, t);
    const f = cuanto > 0 ? this.l[i + 1] : this.l[i]?.de < t - 1 ? this.l[i] : this.l[i - 1];
    if (f) this.a(f);
  }
  /** Has saltado tú a otro sitio: la que se repetía ya no toca */
  soltar() { if (this.repite) { this.repite = null; this.marcar(); } this.parada = null; this.tocada = 0; }

  pasa() {
    if (!this.l.length) return;
    const t = this.m.t(), i = ultima(this.l, t), f = this.l[i];
    if (!this.m.parado() && Date.now() - this.vuelto > 400) {
      if (this.repite && t >= this.repite.a) return this.a(this.repite);
      if (this.para && !this.repite && f) {
        if (t < f.a - .3 && this.parada === f) this.parada = null;
        else if (t >= f.a - .06 && t < f.a + .5 && this.parada !== f) { this.parada = f; this.m.pausa(); }
      }
    }
    if (!this.abierta || i === this.va) return;
    this.filas[this.va]?.removeAttribute('aria-current');
    const fila = this.filas[this.va = i];
    if (!fila) return;
    fila.setAttribute('aria-current', 'true');
    if (!this.busca.value && Date.now() - this.tocada > 4000) this.lista.scrollTop = fila.offsetTop - (this.lista.clientHeight - fila.offsetHeight) / 2;
  }
}

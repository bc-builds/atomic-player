import { barajar, disco, paso } from '../logica/cola';
import { capitulo, claveSerie, esAudio, hora, leerNombre, nombreDe, nombreIdioma, normal, siguiente } from '../logica/nombres';
import { aLetras, comun, cuadrar, deLetras, encontrar, huella, igualar, PULSO, voz, type Huella } from '../logica/oido';
import { enEl, leerSubs, type Frase } from '../logica/subtitulos';
import type { Aparato } from '../logica/tele';
import type { AppAtomic, AppId, EnLog, Ficha, Sub, Video } from '../logica/tipos';
import { CineTele } from './tele';
import { CineMovil, CinePc, type Cine, type Oyente } from './cine';
import { $, boton, crear, opciones } from './dom';
import { Frases } from './frases';
import { clave, corto, esMusica, fuerza, gusto, gustos, intro, lasListas, ponerClip, ponerFuerza, ponerIntro, ponerLista, recordar, recuerdo, sinImagen, videoclip } from './memoria';
import { enFila, escuchar } from './oido';
import { movil, puente, type Modo } from './puente';
import type { Sonido } from './sonido';

const PLAY = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 1.5L14 8L3 14.5Z" fill="currentColor"/></svg>';
const PAUSA = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 2h3.5v12H3ZM9.5 2H13v12H9.5Z" fill="currentColor"/></svg>';
const ESTADOS: Record<string, string> = { curso: 'viendo', pendiente: 'pendiente', terminado: 'vista', abandonado: 'abandonada' };

interface Viendo { v: Video; f: Ficha; todos: Video[]; letras: Frase[]; letras2: Frase[]; sub: string; sub2: string; retraso: number; escala: number; audio: number; velocidad: number; /** La intro de este, encontrada sola */ intro?: { de: number; a: number }; /** Lo que se escucha por detrás se corta al cambiar de vídeo */ corta: AbortController; leidas: Map<string, Promise<Frase[]>> }
let x: Viendo | null = null;
let modo: Modo = 'normal';
let turno = 0;
let hayApps: AppAtomic[] = [];
let alCerrar = () => {};
/** La música: lo que va sonando. «lista» es la tuya, si la has puesto; si no, la carpeta */
let cola: { lista: Video[] | null; orden: Video[] } = { lista: null, orden: [] };
const barra = $<HTMLInputElement>('barra'), menu = $('menu'), cine = $('cine');

const oyente: Oyente = {
  cambia: () => pintar(),
  fin: () => acabar(),
  siguiente: () => $('otro').click(),
  anterior: () => anterior(),
  error: t => { decir(t, true); if (movil && hay('convert')) decir(t + ' Prueba a pasarlo por Atomic Convert (menú Atomic).', true); },
  pistas: p => {
    if (!x) return;
    x.f = { ...x.f, audios: p.audios, subs: [...x.f.subs.filter(s => s.id.startsWith('fuera')), ...p.subs] };
    if (!x.sub) elegirSolo(); else if (x.sub.startsWith('dentro')) motor.dentro?.(Number(x.sub.slice(7)));   // al volver de la tele
    mirarFrases();
    void buscarIntro(x);
  },
  dice: t => decir(t),
  mando: (que, n) => { if (que === 'play') motor.play(); else if (que === 'pausa') motor.pausa(); else if (que === 'ir') motor.ir(n); else tele.volumen(Math.max(0, Math.min(1, tele.nivelVol + n * .05))); },
  letra: t => { if (x?.sub.startsWith('dentro')) poner('letra1', t); },
};
const local: Cine = movil ? new CineMovil(oyente) : new CinePc($<HTMLVideoElement>('video'), oyente);
/** Quien pone la imagen ahora: este aparato o la tele */
let motor = local;
const tele = new CineTele(oyente, () => pintarVolumen(), () => { decir('Ya no se ve en la tele', true); cambiarMotor(local, true); });
const hay = (id: AppId) => hayApps.some(a => a.id === id && a.esta);

// ---- avisos y controles que se esconden solos ----
let relojDicho: ReturnType<typeof setTimeout> | undefined, relojMando: ReturnType<typeof setTimeout> | undefined;
export function decir(texto: string, largo = false) {
  if (!texto) return;
  $('dicho').firstElementChild!.textContent = texto;
  $('dicho').hidden = false;
  clearTimeout(relojDicho);
  relojDicho = setTimeout(() => { $('dicho').hidden = true; }, largo ? 7000 : 1400);
}
function asomar() {
  cine.classList.remove('solo');
  clearTimeout(relojMando);
  relojMando = setTimeout(esconder, 2800);
}
function esconder() {
  const dentro = document.activeElement?.closest('.controles') && document.activeElement.matches(':focus-visible');
  if (x && motor === local && !sinImagen(x.v) && !motor.parado && !frases.abierta && menu.hidden && $('fin').hidden && !dentro && !arrastrando) cine.classList.add('solo');
}

// ---- abrir y cerrar ----
export const viendo = () => x?.v ?? null;
export async function ver(v: Video, todos: Video[], volver: () => void, lista: Video[] | null = null) {
  cola = { lista, orden: [] };
  if (esMusica(v)) ordenar(v, todos);
  return abrirlo(v, todos, volver);
}
async function abrirlo(v: Video, todos: Video[], volver: () => void) {
  const n = ++turno;
  guardar();
  x?.corta.abort();
  x = null;
  alCerrar = volver;
  document.body.classList.add('viendo');
  document.documentElement.classList.toggle('viendo', true);
  $('inicio').hidden = true;
  cine.hidden = false;
  $('fin').hidden = menu.hidden = true;
  $('cabeza').querySelector('h2')!.textContent = nombreDe(v);
  document.title = nombreDe(v) + ' · Atomic Player';
  for (const l of ['letra1', 'letra2']) poner(l, '');
  $('marcas').replaceChildren();
  motor.cerrar();
  frases.limpiar();
  ponerPortada(v);
  asomar();
  let f: Ficha;
  try { f = await puente.mirar(v.id); } catch (e) { if (n === turno) { cerrar(); throw e; } return; }
  if (n !== turno) return;
  const r = recuerdo(v), audio = r?.audio && (movil || r.audio < f.audios.length) ? r.audio : 0;
  x = { v, f, todos, letras: [], letras2: [], sub: '', sub2: '', retraso: r?.retraso ?? 0, escala: r?.escala ?? 1, audio, velocidad: 1, corta: new AbortController(), leidas: new Map() };
  const desde = r && !r.visto && r.t > 15 && !corto(v, r.dur) && r.t < (f.dur || Infinity) - 5 ? r.t : 0;
  motor.velocidad(1);
  if (motor === local) motor.volumen(gustos.volumen);
  mismoVolumen(x, true);
  motor.abrir(v, f, desde, audio);
  if (desde) decir('Sigues en ' + hora(desde));
  pintarCola();
  $('punta').querySelector('img')!.hidden = true;
  delMenu('intro').hidden = !claveSerie(v);
  delMenu('cola').hidden = !esMusica(v);
  pintarClip();
  pintarMas();
  introSaltada = false;
  olvidarPrevias();
  $('marcas').replaceChildren(...(v.marcas ?? []).map(m => { const i = crear('i'); i.style.left = m.t / f.dur * 100 + '%'; return i; }));
  if ('mediaSession' in navigator && !movil) navigator.mediaSession.metadata = new MediaMetadata({ title: nombreDe(v), artist: 'Atomic Player' });
  elegirSolo();
  mirarFrases();
  void puente.apps().then(a => { hayApps = a; }, () => {});
  vigilarSubs(n);
  if (!movil) void buscarIntro(x);   // en Android, cuando el motor ya sabe cuánto dura
}
/** En los audios y en los videoclips sin imagen, la carátula (o el dibujo del sonido) y el título en grande */
function ponerPortada(v: Video) {
  const e = $('portada'), i = e.querySelector('img')!, n = turno;
  cine.classList.toggle('sonido', sinImagen(v));
  cine.classList.toggle('clip', videoclip(v));
  e.hidden = !sinImagen(v) && motor === local;
  i.hidden = true;
  if (e.hidden) return;
  e.querySelector('p')!.textContent = nombreDe(v);
  e.querySelector('.donde')!.textContent = motor === local ? '' : 'Se ve en ' + tele.nombre;
  i.onload = () => { if (n === turno) i.hidden = false; };
  const grande = new Image();   // primero la de la biblioteca, que ya está; en cuanto llega la buena, se cambia
  void puente.miniatura(v.id).then(() => { if (n !== turno) return; i.src = '/foto/' + v.id; grande.src = '/portada/' + v.id; return grande.decode().then(() => { if (n === turno) i.src = grande.src; }); }).catch(() => {});
}
// ---- un videoclip: verlo o quedarse con la carátula. Vale para todos, hasta que lo cambies ----
function pintarClip() {
  if (!x) return;
  $('clip').hidden = !videoclip(x.v);
  $('clip').textContent = gustos.caratula ? 'Ver videoclip' : 'Carátula';
  $('mini').hidden = movil && sinImagen(x.v);
}
/** Cambia sin parar la canción */
function verClip() {
  if (!x) return;
  ponerPortada(x.v);
  motor.caratula?.(sinImagen(x.v));
  pintarClip();
  olvidarPrevias();
  asomar();
}
$('clip').onclick = () => { gusto({ caratula: !gustos.caratula }); verClip(); };
/** Has dicho a mano si lo es */
function serClip(si: boolean) {
  const y = x!;
  guardar();
  ponerClip(y.v, si);
  if (si) ordenar(y.v, y.todos); else cola = { lista: null, orden: [] };
  delMenu('cola').hidden = !si;
  pintarCola();
  mismoVolumen(y);
  cerrarMenu();
  verClip();
  decir(si ? 'Va con tu música' : 'Ya no va con tu música');
}
export function cerrar() {
  turno++;
  guardar();
  x?.corta.abort();
  x = null;
  motor.cerrar();
  if (modo !== 'normal') cambiarModo('normal');
  bloquear(false);
  abrirFrases(false);
  clearTimeout(relojMando);
  clearInterval(cuenta);
  menu.hidden = $('dicho').hidden = cine.hidden = true;
  $('inicio').hidden = false;
  document.body.classList.remove('viendo');
  document.documentElement.classList.remove('viendo');
  document.title = 'Atomic Player';
  alCerrar();
}
function guardar() {
  if (!x || !motor.dur || (motor.cargando && !motor.t)) return;
  const t = motor.t, dur = motor.dur;
  if (corto(x.v, dur)) return;
  recordar(x.v, { t, dur, visto: t >= dur * .94, audio: x.audio, retraso: x.retraso, escala: x.escala });
}
setInterval(() => { if (x && !motor.parado) guardar(); }, 5000);
addEventListener('pagehide', guardar);
document.addEventListener('visibilitychange', () => { if (document.hidden) guardar(); });

// ---- subtítulos ----
const nombreSub = (s: Sub) => s.nombre + (s.id.startsWith('dentro') ? '' : ' / archivo');
/** Los últimos que pusiste en este vídeo; si no, los de tu idioma de siempre, y nunca si ya hablan en él */
function elegirSolo() {
  const { v, f } = x!, r = recuerdo(v);
  const busca = (id?: string) => f.subs.find(s => s.id === id)?.id ?? '';
  if (r?.sub !== undefined) { if (r.sub && busca(r.sub)) void ponerSub(1, r.sub, false); if (r.sub2 && busca(r.sub2)) void ponerSub(2, r.sub2, false); return; }
  const mio = gustos.idioma ?? 'es';
  if (!mio || f.audios[x!.audio]?.idioma === mio) return;
  const s = f.subs.find(s => s.idioma === mio) ?? (f.subs.length === 1 && f.subs[0].id.startsWith('fuera') && !f.subs[0].idioma ? f.subs[0] : undefined);
  if (s) void ponerSub(1, s.id, false);
}
async function ponerSub(cual: 1 | 2, id: string, aMano = true) {
  const n = turno, y = x!;
  if (cual === 1) { y.sub = id; y.letras = []; } else { y.sub2 = id; y.letras2 = []; }
  poner('letra' + cual, '');
  if (aMano) {
    recordar(y.v, cual === 1 ? { sub: id } : { sub2: id, sub: y.sub });
    if (cual === 1) { const l = y.f.subs.find(s => s.id === id)?.idioma; if (!id || l) gusto({ idioma: id ? l : '' }); }
  }
  const delMotor = id.startsWith('dentro') && !!motor.dentro;
  if (cual === 1) motor.dentro?.(delMotor ? Number(id.slice(7)) : null);
  if (cual === 1 || !id) mirarFrases();
  if (!id || delMotor) return;
  const espera = setTimeout(() => decir('Leyendo los subtítulos…', true), 700);
  try {
    const l = await leer(y, id);
    if (n !== turno || (cual === 1 ? y.sub : y.sub2) !== id) return;
    if (cual === 1) { y.letras = l; void cuadrarSolo(y, id); } else { y.letras2 = l; mirarFrases(); }
    $('dicho').hidden = true;
    pintar();
  } catch (e) { if (n === turno) decir((e as Error).message, true); } finally { clearTimeout(espera); }
}
/** De la hora del vídeo a la de sus subtítulos */
const enSubs = (t: number) => (t - (x?.retraso ?? 0)) / (x?.escala ?? 1);
function leer(y: Viendo, id: string) {
  let l = y.leidas.get(id);
  if (!l) {
    l = puente.sub(y.v.id, id).then(t => { const l = leerSubs(t); if (!l.length) throw Error('Esos subtítulos están vacíos.'); return l; });
    y.leidas.set(id, l);
    l.catch(() => y.leidas.delete(id));
  }
  return l;
}

// ---- la lista de frases ----
const frases = new Frases({ t: () => enSubs(motor.t), ir: t => { $('fin').hidden = true; clearInterval(cuenta); motor.ir(t * (x?.escala ?? 1) + (x?.retraso ?? 0)); pintar(); }, play: () => motor.play(), pausa: () => motor.pausa(), parado: () => motor.parado });
let puestas = '';   // de qué subtítulos son las de la lista
/** Las de los subtítulos puestos; sin ninguno, las de tu idioma o las primeras */
const fuente = () => x!.sub || (x!.f.subs.find(s => s.idioma === (gustos.idioma || 'es')) ?? x!.f.subs[0])?.id || '';
function mirarFrases() {
  if (!x) return;
  $('verfrases').hidden = !x.f.subs.length;
  if (!x.f.subs.length) abrirFrases(false); else if (frases.abierta) void cargarFrases();
}
async function cargarFrases() {
  const y = x!, id = fuente(), clave = [turno, id, y.sub2, y.letras2.length].join('|');
  if (!id || (puestas === clave && frases.hay)) return frases.hay;
  if (!y.leidas.has(id) || !frases.hay) frases.poner([], [], 'Leyendo las frases…');
  puestas = clave;
  try {
    const l = await leer(y, id);
    if (x !== y || puestas !== clave) return false;
    frases.poner(l, y.sub2 === id ? [] : y.letras2, '');
    frases.pasa();
    return true;
  } catch (e) { if (x === y && puestas === clave) { puestas = ''; frases.avisar((e as Error).message); if (!frases.abierta) decir((e as Error).message, true); } return false; }
}
function abrirFrases(si: boolean) {
  if (si === frases.abierta) return;
  frases.abrir(si);
  cine.classList.toggle('confrases', si);
  $('verfrases').setAttribute('aria-expanded', String(si));
  if (si) { if (!menu.hidden) cerrarMenu(); llena = false; motor.llenar?.(false); void cargarFrases(); }
  hacerSitio();
  asomar();
}
/** Las teclas valen aunque la lista esté cerrada */
async function conFrases(f: () => void) {
  if (!x?.f.subs.length) return decir('No tiene subtítulos');
  const reloj = setTimeout(() => decir('Leyendo las frases…', true), 300);
  const hay = await cargarFrases();
  clearTimeout(reloj);
  if (hay) f();
}
/** Con la lista abierta, la imagen se aparta para que no la tape */
function hacerSitio() {
  const alto = $('mando').offsetHeight;
  if (alto) cine.style.setProperty('--mando', alto + 'px');
  const c = cine.getBoundingClientRect(), si = frases.abierta && modo !== 'mini' && !document.body.classList.contains('pequeno') && c.height > 0, r = $('frases').getBoundingClientRect(), debajo = r.width > c.width * .9;
  const arriba = si ? $('cabeza').offsetHeight : 0, abajo = si ? debajo ? c.bottom - r.top : alto : 0, derecha = si && !debajo ? r.width : 0;
  for (const [k, v] of Object.entries({ arriba, abajo, derecha })) cine.style.setProperty('--h-' + k, v + 'px');
  motor.hueco?.({ arriba: arriba / innerHeight, abajo: abajo / innerHeight, derecha: derecha / innerWidth });
}
new ResizeObserver(() => hacerSitio()).observe($('mando'));
addEventListener('resize', () => hacerSitio());

export function anadirSub(s: Sub, poner: boolean = true) {
  if (!x) return;
  if (!x.f.subs.some(y => y.id === s.id)) x.f.subs.unshift(s);
  if (poner) void ponerSub(1, s.id); else mirarFrases();
  if (!menu.hidden) abrirMenu(menu.dataset.cual!);
}
/** Atomic Sub los deja al lado del vídeo: en cuanto aparecen, se ponen */
function vigilarSubs(n: number) {
  if (!puente.subsNuevos) return;
  const reloj = setInterval(async () => {
    if (n !== turno || !x) return clearInterval(reloj);
    const l = await puente.subsNuevos!(x.v.id).catch(() => []);
    if (n !== turno || !x) return;
    for (const s of l.filter(s => !x!.f.subs.some(y => y.id === s.id))) {
      anadirSub(s, !x.sub);
      decir(`Han llegado subtítulos: ${s.nombre}`, true);
    }
  }, 3000);
}
function poner(donde: string, texto: string) {
  const e = $(donde);
  if (e.dataset.t === texto) return;
  e.dataset.t = texto;
  e.replaceChildren(...(texto ? texto.split('\n').map(l => { const d = crear('div'); d.append(crear('span', '', l)); return d; }) : []));
}

// ---- lo que se ve ----
let arrastrando = false;
function pintar() {
  const t = arrastrando ? Number(barra.value) : motor.t, dur = motor.dur;
  cine.classList.toggle('cargando', !!x && motor.cargando && !!$('dicho').hidden);
  if (!x) return;
  $('van').textContent = hora(t);
  $('total').textContent = hora(dur);
  barra.max = String(dur || 1);
  if (!arrastrando) barra.value = String(t);
  barra.setAttribute('aria-valuetext', `${hora(t)} de ${hora(dur)}`);
  barra.parentElement!.style.setProperty('--p', (dur ? t / dur * 100 : 0) + '%');
  if ($('dale').dataset.parado !== String(motor.parado)) {
    $('dale').dataset.parado = String(motor.parado);
    $('dale').innerHTML = motor.parado ? PLAY : PAUSA;
    $('dale').setAttribute('aria-label', motor.parado ? 'Reproducir' : 'Pausa');
    if (motor.parado) { cine.classList.remove('solo'); guardar(); } else asomar();
  }
  if (!x.sub.startsWith('dentro') || !motor.dentro) poner('letra1', enEl(x.letras, enSubs(motor.t)));
  poner('letra2', enEl(x.letras2, enSubs(motor.t)));
  if (motor === tele) tele.letras(x.letras, x.letras2, x.retraso, x.escala);
  mirarIntro();
  frases.pasa();
  mirarApagado();
}

// ---- la intro ----
let introSaltada = false;
/** La que marcaste tú manda; si no, la que se ha encontrado sola */
function suIntro() {
  if (!x) return null;
  const i = intro(claveSerie(x.v));
  return i?.no ? null : i && i.a > i.de ? i : x.intro ? { ...x.intro, sola: i?.sola } : null;
}
function saltarIntro() { const i = suIntro(); if (!i) return; introSaltada = true; motor.ir(i.a); decir('Intro saltada'); }
function mirarIntro() {
  const i = suIntro(), t = motor.t, esta = !!i && !arrastrando && t >= i.de && t < i.a - 1;
  if (esta && i.sola && !introSaltada && !motor.parado && !motor.cargando) return saltarIntro();
  $('saltar').hidden = !esta;
}
const MIRA = 600;   // las intros van al principio: con diez minutos sobra
const suHuella = (v: Video, dura: number, corta: AbortSignal) => enFila(() => huella(escuchar(v.id, 0, dura, 0, corta)));
/** Compara el sonido con el de otro episodio: lo que suena igual en los dos es la intro. Después basta con reconocerla */
async function buscarIntro(y: Viendo) {
  const serie = claveSerie(y.v), i = intro(serie), dur = motor.dur || y.f.dur || y.v.dur || 0;
  if (!serie || y.intro || i?.no || (i && i.a > i.de) || buscando === y || !dur) return;
  const suyos = y.todos.filter(v => claveSerie(v) === serie && v.id !== y.v.id), sig = siguiente(y.v, y.todos);
  suyos.sort((a, b) => Number(b === sig) - Number(a === sig) || Math.abs(cap(a) - cap(y.v)) - Math.abs(cap(b) - cap(y.v)));
  const con = [i?.huella?.slice(0, 40) ?? '', ...suyos.slice(0, 2).map(v => clave(v))].join('|'), r = recuerdo(y.v)?.intro;
  if (r?.a) { y.intro = r; return pintar(); }
  if (r?.con === con || (!suyos.length && !i?.huella)) return;
  buscando = y;
  try {
    await new Promise(r => setTimeout(r, 1500));   // primero, que arranque el vídeo
    if (x !== y) return;
    const s = y.corta.signal, dura = Math.min(MIRA, dur * .5), mia = await suHuella(y.v, dura, s);
    let sale = i?.huella ? await encontrar(deLetras(i.huella), mia) : null;
    for (const otro of sale ? [] : suyos.slice(0, 2)) {
      let suya: Huella;
      try { suya = await suHuella(otro, dura, s); } catch (e) { if (s.aborted) throw e; continue; }
      const c = await comun(mia, suya);
      if (!c) continue;
      sale = { de: c.a * PULSO, a: (c.a + c.largo) * PULSO };
      ponerIntro(serie, { de: 0, a: 0, ...intro(serie), huella: aLetras(mia.slice(c.a, c.a + c.largo)) });
      if (x === y && !i?.huella) decir(`He encontrado la intro: ${hora(sale.de)} a ${hora(sale.a)}`, true);
      break;
    }
    if (s.aborted) return;
    recordar(y.v, { intro: sale ? { ...sale, con } : { de: 0, a: 0, con } });
    if (sale) y.intro = sale;
  } catch (e) { if (!y.corta.signal.aborted) console.error('intro', e); } finally {
    if (buscando === y) buscando = null;
    if (x === y) { pintar(); if (!menu.hidden && menu.dataset.cual === 'intro') abrirMenu('intro'); }
  }
}
let buscando: Viendo | null = null;
const cap = (v: Video) => { const t = leerNombre(v.nombre); return t.temporada! * 1000 + t.episodio!; };

// ---- subtítulos cuadrados solos ----
/** Escucha cuándo hablan y lo encaja con cuándo salen las letras. null si no lo ve claro */
async function ajustar(y: Viendo, l: Frase[]) {
  const dur = motor.dur || y.f.dur, s = y.corta.signal, sitios = !dur ? [] : dur < 1500 ? [{ t: 0, d: dur }] : [.12, .47, .8].map(k => ({ t: dur * k, d: 420 }));
  return enFila(async () => {
    const trozos = [];
    for (const { t, d } of sitios) trozos.push({ t, v: await voz(escuchar(y.v.id, t, d, y.audio, s)) });
    return trozos.length ? cuadrar(l, trozos.filter(t => t.v[0].length > 100)) : null;
  });
}
const signo = (n: number) => `${n > 0 ? '+' : ''}${String(n).replace('.', ',')} s`;
function ponerAjuste(y: Viendo, retraso: number, escala: number) { y.retraso = retraso; y.escala = escala; frases.soltar(); guardar(); pintar(); }
/** Los que vienen en un archivo aparte suelen ser de otra copia. Una vez por archivo, y solo si se nota y está claro */
async function cuadrarSolo(y: Viendo, id: string) {
  const r = recuerdo(y.v);
  if (!id.startsWith('fuera') || esAudio(y.v) || r?.cuadrado === id || y.retraso || y.escala !== 1 || y.letras.length < 20) return;
  try {
    await new Promise(r => setTimeout(r, 2000));
    if (x !== y || y.sub !== id) return;
    const a = await ajustar(y, y.letras);
    if (x !== y || y.sub !== id || y.retraso || y.escala !== 1) return;
    recordar(y.v, { cuadrado: id });
    if (!a || (a.escala === 1 && Math.abs(a.retraso) < .6)) return;
    ponerAjuste(y, a.retraso, a.escala);
    decir('Subtítulos cuadrados: ' + (a.escala === 1 ? signo(a.retraso) : 'iban a otra velocidad'), true);
  } catch (e) { if (!y.corta.signal.aborted) console.error('cuadrar', e); }
}

// ---- la música: el orden, repetir y el mismo volumen ----
const delMenu = (l: string) => $('menus').querySelector<HTMLElement>(`[data-menu=${l}]`)!;
function ordenar(v: Video, todos: Video[]) { const l = cola.lista ?? disco(v, todos, esMusica); cola.orden = gustos.azar ? barajar(l, v) : l; }
const proxima = (y: Viendo, cuanto: 1 | -1 = 1) => esMusica(y.v) ? paso(cola.orden, y.v, cuanto, gustos.repetir === 'todo') : cuanto > 0 ? siguiente(y.v, y.todos) : null;
function anterior() { if (!x) return; const a = motor.t < 4 && proxima(x, -1); if (a) void ir(a); else motor.ir(0); }
function pintarCola() { if (!x) return; $('otro').hidden = !proxima(x); $('previa').hidden = !esMusica(x.v); }
/** Mide la canción y la sube o la baja. Si es nueva se mide mientras empieza; la siguiente, antes de que toque */
function mismoVolumen(y: Viendo, ya = false) {
  const si = esMusica(y.v) && gustos.igual !== false, db = si ? fuerza(y.v) : 0;
  motor.ganancia(db ?? 0, ya);
  if (!si) return;
  void (async () => {
    if (db === undefined) { await medir(y.v, y); if (x === y && gustos.igual !== false) motor.ganancia(fuerza(y.v) ?? 0, false); }
    const sig = x === y && proxima(y);
    if (sig) await medir(sig, y);
  })();
}
async function medir(v: Video, y: Viendo) {
  if (fuerza(v) !== undefined) return;
  try { ponerFuerza(v, await enFila(() => igualar(escuchar(v.id, 0, MIRA, 0, y.corta.signal)))); } catch (e) { if (!y.corta.signal.aborted) console.error('volumen', e); }
}

// ---- apagado solo ----
let apagar: 0 | 'fin' | number = 0;   // a qué hora, o al acabar este
function mirarApagado() {
  if (typeof apagar !== 'number' || !apagar || Date.now() < apagar) return pintarMas();
  apagar = 0;
  apagado();
}
function apagado() {
  clearInterval(cuenta);
  if (x) { motor.pausa(); guardar(); decir('Apagado', true); }
  if (!$('fin').hidden) $('fin').querySelector('h2')!.textContent = 'Apagado';
  pintarMas();
}
setInterval(mirarApagado, 1000);
function pintarMas() {
  const quedan = typeof apagar === 'number' && apagar ? Math.ceil((apagar - Date.now()) / 60000) + ' min' : apagar ? 'al acabar' : '', v = x && x.velocidad !== 1 ? String(x.velocidad).replace('.', ',') + '×' : '', t = ['Más', v, quedan].filter(Boolean).join(' / ');
  if (delMenu('mas').textContent !== t) delMenu('mas').textContent = t;
}
let pintado = 0;   // con doce veces por segundo sobra, y gasta menos batería
(function vuelta(ya: number) { if (x && !motor.parado && ya - pintado > 80) { pintado = ya; pintar(); } requestAnimationFrame(vuelta); })(0);

let cuenta: ReturnType<typeof setInterval> | undefined;
function acabar() {
  if (!x) return;
  const { v } = x, quieto = apagar === 'fin', sig = proxima(x), g = $('fin').lastElementChild!, h = $('fin').querySelector('h2')!;
  if (!corto(v, motor.dur)) recordar(v, { t: motor.dur, dur: motor.dur, visto: true });
  if (quieto) apagar = 0;
  else if (esMusica(v) && gustos.repetir === 'una') { motor.ir(0); return motor.play(); }
  else if (sig && esMusica(v)) return void ir(sig);   // la música no espera
  clearInterval(cuenta);
  g.replaceChildren();
  const quitar = () => { clearInterval(cuenta); $('fin').hidden = true; };
  if (quieto) h.textContent = 'Apagado';
  else if (sig) {
    let quedan = 8;
    const va = () => { quitar(); void ir(sig); };
    const pinta = () => { h.textContent = `Siguiente en ${quedan}: ${nombreDe(sig)}`; };
    pinta();
    cuenta = setInterval(() => { if (--quedan <= 0) va(); else pinta(); }, 1000);
    g.append(boton('Ver ya', va), boton('Ahora no', () => { quitar(); }));
  } else h.textContent = 'Se acabó';
  if (quieto && sig) g.append(boton('Siguiente', () => { quitar(); void ir(sig); }));
  if (!sig) g.append(boton('Otra vez', () => { quitar(); motor.ir(0); motor.play(); }));
  if (hay('log') && !v.titulo && !esMusica(v)) g.append(boton('Apuntar en Atomic Log', () => { clearInterval(cuenta); void pasar('log'); }));
  g.append(boton('Volver', cerrar));
  $('fin').hidden = false;
  cine.classList.remove('solo');
}
const ir = (v: Video) => abrirlo(v, x!.todos, alCerrar).catch(e => decir(e.message, true));

async function pasar(a: AppId) {
  if (!x) return;
  menu.hidden = true;
  const v = x.v;
  if (a !== 'log' && a !== 'french') motor.pausa();
  if (a === 'sub') motor.play();   // mientras escucha puedes seguir viéndolo
  try { decir(await puente.pasar(a, ['sub', 'convert', 'send'].includes(a) ? v.id : null, a === 'log' ? leerNombre(v.nombre).titulo : ''), true); } catch (e) { decir((e as Error).message, true); }
}

// ---- menús ----
function abrirMenu(cual: string) {
  const y = x!, ya = cual;
  menu.dataset.cual = ya;
  menu.replaceChildren();
  if (cual === 'subs') {
    const lista: [string, string][] = [['', 'Sin subtítulos'], ...y.f.subs.map(s => [s.id, nombreSub(s)] as [string, string])];
    menu.append(opciones('Subtítulos', 'sub', lista, y.sub, v => void ponerSub(1, v)));
    // dos a la vez: uno en el idioma que estudias y otro en el tuyo
    const otros = lista.filter(([id]) => !id || !motor.dentro || !id.startsWith('dentro'));
    if (y.f.subs.length > 1 && otros.length > 1) menu.append(opciones('Otros a la vez, arriba', 'sub2', otros.map(([a, b]) => [a, a ? b : 'Ninguno']), y.sub2, v => void ponerSub(2, v)));
    menu.append(opciones('Tamaño', 'letra', [['pequena', 'Pequeño'], ['normal', 'Normal'], ['grande', 'Grande']], gustos.letra, v => { gusto({ letra: v as 'normal' }); letra(); }));
    if (y.sub.startsWith('fuera') || (y.sub && !motor.dentro)) {
      const f = crear('fieldset'), g = crear('div', 'grupo'), cuanto = crear('span', 'dato');
      const mueve = (d: number) => { y.retraso = Math.round((y.retraso + d) * 100) / 100; cuanto.textContent = signo(y.retraso); guardar(); pintar(); };
      mueve(0);
      g.append(boton('Antes', () => mueve(-.25)), cuanto, boton('Después', () => mueve(.25)));
      const solo = boton('Cuadrarlos solos', () => {
        solo.disabled = true;
        solo.textContent = 'Escuchando…';
        const id = y.sub, dilo = (t: string) => { if (x === y) { decir(t, true); if (!menu.hidden && menu.dataset.cual === 'subs') abrirMenu('subs'); } };
        void leer(y, id).then(l => ajustar(y, l)).then(a => {
          if (x !== y || y.sub !== id) return;
          recordar(y.v, { cuadrado: id });
          if (!a) return dilo('No lo veo claro. Prueba a moverlos tú.');
          ponerAjuste(y, a.retraso, a.escala);
          dilo('Subtítulos cuadrados: ' + signo(a.retraso));
        }).catch(e => dilo((e as Error).message));
      });
      g.append(solo);
      if (y.escala !== 1) g.append(boton('Como venían', () => { ponerAjuste(y, 0, 1); abrirMenu('subs'); }));
      f.append(crear('legend', '', 'Si no cuadran'), g);
      menu.append(f);
    }
    const g = crear('div', 'grupo');
    g.append(boton('Cargar un archivo', () => void puente.cargarSub().then(s => { if (s) anadirSub(s); }, e => decir(e.message, true))));
    if (hay('sub') && !esAudio(y.v)) g.append(boton('Crearlos con Atomic Sub', () => void pasar('sub')));
    menu.append(g);
  } else if (cual === 'audio') {
    if (y.f.audios.length > 1) menu.append(opciones('Audio', 'audio', y.f.audios.map(a => [String(a.n), [a.idioma ? nombreIdioma(a.idioma) : `Pista ${a.n + 1}`, a.titulo].filter(Boolean).join(' / ')]), String(y.audio), v => { y.audio = Number(v); motor.audio(y.audio); guardar(); }));
    if (motor === tele) menu.append(crear('p', 'pequeno', 'Las voces claras y el modo noche no llegan a la tele.')); else menu.append(opciones('Cómo se oye', 'sonido', [['', 'Normal'], ['voces', 'Voces claras'], ['noche', 'Modo noche']], gustos.sonido ?? '', v => { gusto({ sonido: v as Sonido }); motor.sonido(v as Sonido); }),
      crear('p', 'pequeno', 'Voces claras sube los diálogos. Modo noche baja lo fuerte y sube lo flojo.'));
  } else if (cual === 'intro') {
    const serie = claveSerie(y.v), suya = intro(serie), i = suya && (suya.de || suya.a) ? suya : undefined, va = suIntro(), g = crear('div', 'grupo');
    const marcar = (n: { de: number; a: number }) => { introSaltada = true; ponerIntro(serie, { ...suya, no: false, ...n }); abrirMenu('intro'); pintar(); };
    menu.append(crear('h3', '', 'La intro de ' + leerNombre(y.v.nombre).titulo), crear('p', '', i ? 'La has marcado tú. Vale para todos sus episodios.' : suya?.no ? 'No la busco en esta serie.' : va ? `La he encontrado sola: de ${hora(va.de)} a ${hora(va.a)}.` : buscando === y ? 'Buscándola: comparo el sonido con otro episodio…' : 'No la he encontrado. Márcala una vez y vale para todos sus episodios.'));
    g.append(boton(`Empieza aquí${i ? ' / ' + hora(i.de) : ''}`, () => marcar({ de: motor.t, a: i && i.a > motor.t ? i.a : 0 })),
      boton(`Acaba aquí${i?.a ? ' / ' + hora(i.a) : ''}`, () => marcar({ de: i && i.de < motor.t ? i.de : 0, a: motor.t })));
    menu.append(g);
    menu.append(opciones('Cuando llegue', 'intro', [['', 'Enseñar un botón'], ['sola', 'Saltarla sola'], ['no', 'Nada']], suya?.no ? 'no' : suya?.sola ? 'sola' : '', v => { ponerIntro(serie, { de: 0, a: 0, ...intro(serie), sola: v === 'sola', no: v === 'no' }); if (v !== 'no') void buscarIntro(y); pintar(); }));
    if (i) menu.append(boton('Quitar la marca', () => { ponerIntro(serie, { ...suya!, de: 0, a: 0 }); void buscarIntro(y); abrirMenu('intro'); pintar(); }));
  } else if (cual === 'tele') menuTele();
  else if (cual === 'cola') {
    const rehacer = () => { ordenar(y.v, y.todos); pintarCola(); mismoVolumen(y); }, g = crear('div', 'opciones'), f = crear('fieldset');
    menu.append(opciones('Orden', 'azar', [['', 'Seguidas'], ['si', 'Al azar']], gustos.azar ? 'si' : '', v => { gusto({ azar: !!v }); rehacer(); }),
      opciones('Repetir', 'repetir', [['', 'Nada'], ['todo', 'Todas'], ['una', 'Esta']], gustos.repetir ?? '', v => { gusto({ repetir: v as '' }); rehacer(); }),
      opciones('Volumen', 'igual', [['si', 'El mismo en todas'], ['', 'Como venga']], gustos.igual === false ? '' : 'si', v => { gusto({ igual: !!v }); mismoVolumen(y); }));
    for (const l of lasListas()) {
      const e = crear('label'), c = crear('input'), k = clave(y.v);
      Object.assign(c, { type: 'checkbox', checked: l.claves.includes(k) });
      c.onchange = () => ponerLista(l.nombre, c.checked ? [...l.claves.filter(z => z !== k), k] : l.claves.filter(z => z !== k));
      e.append(c, crear('span', '', l.nombre));
      g.append(e);
    }
    f.append(crear('legend', '', 'Está en tus listas'), g);
    menu.append(g.childElementCount ? f : crear('p', 'pequeno', 'Las listas se hacen en el inicio, en la biblioteca.'));
  } else if (cual === 'mas') menu.append(opciones('Apagarse solo', 'apagar', [['0', 'No'], ...[15, 30, 45, 60, 90].map(n => [String(n), n + ' min'] as [string, string]), ['fin', 'Al acabar este']], apagar === 'fin' ? 'fin' : typeof apagar === 'number' && apagar ? '' : '0', v => { apagar = v === 'fin' ? v : Number(v) && Date.now() + Number(v) * 60000; pintarMas(); decir(!apagar ? 'No se apaga' : v === 'fin' ? 'Se para al acabar este' : `Se para en ${v} minutos`, true); }), opciones('Velocidad', 'velocidad', [.5, .75, 1, 1.25, 1.5, 1.75, 2].map(v => [String(v), String(v).replace('.', ',') + '×']), String(y.velocidad), v => velocidad(Number(v))),
    ...(esAudio(y.v) || y.v.titulo || claveSerie(y.v) ? [] : [opciones('Es un videoclip', 'esclip', [['1', 'Sí'], ['', 'No']], videoclip(y.v) ? '1' : '', v => serClip(!!v))]));
  else {
    menu.append(crear('h3', '', 'Pasárselo a otra app'));
    const g = crear('div', 'grupo');
    const HACE: [AppId, string][] = [['sub', 'Subtitular con Sub'], ['convert', 'Convertir con Convert'], ['send', 'Mandar con Send'], ['log', 'Apuntar en Log'], ['french', 'Abrir French']];
    g.append(...HACE.filter(([a]) => hay(a) && !(a === 'log' && y.v.titulo) && !(a === 'log' && esMusica(y.v)) && !(a === 'sub' && esAudio(y.v))).map(([a, t]) => boton(t, () => void pasar(a))));
    if (puente.ensenar) g.append(boton('Ver en su carpeta', () => void puente.ensenar!(y.v.id)));
    if (!g.childElementCount) menu.append(crear('p', '', 'No tienes ninguna instalada que pueda con esto.')); else menu.append(g);
    if (y.v.marcas?.length) {
      const f = crear('fieldset'), l = crear('div', 'momentos');
      l.append(...y.v.marcas.map(m => boton(`${hora(m.t)}  ${m.texto}`, () => { motor.ir(Math.max(0, m.t - 8)); motor.play(); })));
      f.append(crear('legend', '', 'Momentos de Atomic Elo'), l);
      menu.append(f);
    }
    void puente.enLog?.().then(l => { const s = resumenLog(y.v, l); if (s && menu.dataset.cual === 'atomic' && !menu.hidden) menu.append(crear('p', 'pequeno', s)); });
  }
  menu.hidden = false;
  for (const b of cine.querySelectorAll<HTMLElement>('[data-menu]')) b.setAttribute('aria-expanded', String(b.dataset.menu === cual));
}
// ---- la tele ----
/** Sigue por donde iba, en el otro sitio */
function cambiarMotor(m: Cine, parado = motor.parado) {
  if (m === motor) return;
  const t = motor.t;
  if (modo !== 'normal') cambiarModo('normal');
  bloquear(false);
  motor.cerrar();
  motor = m;
  cine.classList.toggle('entele', m === tele);
  $('tele').textContent = m === tele ? tele.nombre : 'Tele';
  $('tele').classList.toggle('lleno', m === tele);
  pintarVolumen();
  if (!x) return;
  const y = x;
  ponerPortada(y.v);
  motor.velocidad(y.velocidad);
  mismoVolumen(y, true);
  motor.abrir(y.v, y.f, t, y.audio);
  if (parado) motor.pausa();
  poner('letra1', '');
  if (y.sub && !y.letras.length) void ponerSub(1, y.sub, false);
  else if (y.sub.startsWith('dentro') && motor.dentro) { y.letras = []; motor.dentro(Number(y.sub.slice(7))); }
  hacerSitio();
  asomar();
}
function menuTele() {
  menu.append(crear('h3', '', 'Verlo en la tele'));
  if (tele.conectada) return menu.append(crear('p', '', `Se ve en ${tele.nombre}. Los mandos se quedan aquí.`), boton('Volver a verlo aquí', () => { cerrarMenu(); const p = motor.parado; cambiarMotor(local, p); tele.soltar(); }));
  const g = crear('div', 'grupo'), p = crear('p', '', 'Buscando teles en tu wifi…'), hay = new Map<string, Aparato>(), mio = {};
  buscandoTele = mio;
  menu.append(p, g);
  const sigue = () => buscandoTele === mio && !menu.hidden && menu.dataset.cual === 'tele' && !!x;
  void (async () => {
    for (let vez = 0; vez === 0 || sigue(); vez++) {
      const l = await puente.teles().catch(() => []);
      if (!sigue()) return;
      for (const a of l) if (!hay.has(a.id)) { hay.set(a.id, a); g.append(boton(a.nombre, () => void alaTele(a))); }
      p.textContent = hay.size ? 'Elige una. El vídeo va por tu wifi, no sale de casa.' : vez < 2 ? 'Buscando teles en tu wifi…' : 'No veo ninguna. Tiene que ser un Chromecast o una tele con Google Cast, encendida y en la misma wifi.';
      await new Promise(r => setTimeout(r, 1500));
    }
  })();
}
let buscandoTele: object | null = null;
async function alaTele(a: Aparato) {
  cerrarMenu();
  decir(`Conectando con ${a.nombre}…`, true);
  try { await tele.conectar(a); } catch (e) { return decir((e as Error).message, true); }
  if (!x) return tele.soltar();   // te has ido mientras
  cambiarMotor(tele);
  decir('Se ve en ' + a.nombre, true);
}
export function resumenLog(v: Video, l: EnLog[]): string {
  if (v.titulo || esMusica(v)) return '';
  const t = leerNombre(v.nombre), tipo = t.episodio === undefined ? 'peli' : 'serie';
  const f = l.find(f => f.tipo === tipo && normal(f.titulo) === normal(t.titulo) && (!f.anio || !t.anio || Math.abs(f.anio - t.anio) <= 1));
  if (!f) return '';
  const va = f.tipo === 'serie' && f.estado === 'curso' && f.avance ? `, vas por ${capitulo({ titulo: '', temporada: f.temporada ?? 1, episodio: f.avance })}` : '';
  return `En Atomic Log: ${ESTADOS[f.estado] ?? f.estado}${va}${f.nota ? `, le pusiste un ${f.nota}` : ''}`;
}
function cerrarMenu() { menu.hidden = true; for (const b of cine.querySelectorAll('[data-menu]')) b.setAttribute('aria-expanded', 'false'); asomar(); }
function velocidad(v: number) { x!.velocidad = v; motor.velocidad(v); pintarMas(); }
const letra = () => { cine.dataset.letra = gustos.letra; };
letra();

// ---- mandos ----
const alternar = () => { if (!x) return; if (motor.parado) { $('fin').hidden = true; clearInterval(cuenta); motor.play(); } else motor.pausa(); };
const saltar = (s: number) => { if (!x) return; $('fin').hidden = true; clearInterval(cuenta); frases.soltar(); motor.ir(motor.t + s); decir((s > 0 ? '+' : '−') + Math.abs(s) + ' s'); asomar(); };
function volumen(v: number, dilo = true) {
  v = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  if (motor === local) gusto({ volumen: v });   // el de la tele es de la tele
  motor.volumen(v);
  pintarVolumen();
  if (dilo) decir(`Volumen ${Math.round(v * 100)}`);
}
const elVolumen = () => motor === local ? gustos.volumen : tele.nivelVol;
function pintarVolumen() {
  const e = $('volumen').querySelector('input')!, v = elVolumen();
  e.value = String(v);
  e.parentElement!.style.setProperty('--p', v * 100 + '%');
}
let antesMudo = 1;
const mudo = () => { if (elVolumen()) { antesMudo = elVolumen(); volumen(0); } else volumen(antesMudo); };
function cambiarModo(m: Modo) {
  modo = m;
  void puente.modo?.(m);
  pintarModo();
}
function pintarModo() {
  document.body.classList.toggle('mini', modo === 'mini');
  document.body.classList.toggle('completa', modo === 'completa');
  $('mini').textContent = modo === 'mini' ? 'Agrandar' : 'Mini';
  $('completa').textContent = modo === 'completa' ? 'Ventana' : 'Completa';
  hacerSitio();
}
/** Atrás, por pasos: el menú, la pantalla completa, el vídeo. false si ya no hay nada que cerrar */
export function atras(): boolean {
  if (!$('bloqueo').hidden) asomarCandado(); else if (!menu.hidden) cerrarMenu(); else if (frases.abierta) abrirFrases(false); else if (modo !== 'normal') cambiarModo('normal'); else if (!cine.hidden) cerrar(); else return false;
  return true;
}

$('volver').onclick = cerrar;
$('dale').onclick = alternar;
$('atras').onclick = () => saltar(-10);
$('alante').onclick = () => saltar(10);
$('otro').onclick = () => { const s = x && proxima(x); if (s) void ir(s); };
$('previa').onclick = anterior;
$('mini').onclick = () => movil ? puente.cine!('mini') : cambiarModo(modo === 'mini' ? 'normal' : 'mini');
$('completa').onclick = () => movil ? puente.cine!('girar') : cambiarModo(modo === 'completa' ? 'normal' : 'completa');
$('mudo').onclick = mudo;
$('saltar').onclick = saltarIntro;
$('verfrases').onclick = () => abrirFrases(!frases.abierta);
$('bloquear').onclick = () => bloquear(true);
$('volumen').querySelector('input')!.oninput = e => volumen(Number((e.target as HTMLInputElement).value), false);
for (const donde of ['menus', 'cabeza']) $(donde).addEventListener('click', e => {
  const c = (e.target as HTMLElement).closest<HTMLElement>('[data-menu]')?.dataset.menu;
  if (!c || !x) return;
  if (!menu.hidden && menu.dataset.cual === c) cerrarMenu(); else abrirMenu(c);
});

/** La foto de por donde pasas. Se piden de una en una y solo la última: así va al paso del dedo */
const previas = new Map<number, string>();
let pidiendo = false, quiere = -1, asomada = 0;
function olvidarPrevias() { for (const u of previas.values()) if (u) URL.revokeObjectURL(u); previas.clear(); quiere = -1; $('punta').hidden = true; }
function ensenarPrevia() { const u = previas.get(quiere), i = $('punta').querySelector('img')!; if (u === undefined) return; i.hidden = !u; if (u && i.src !== u) i.src = u; }
async function pedirPrevia(t: number) {
  const v = x!.v, paso = Math.max(5, motor.dur / 150);   // unas 150 por vídeo, y no más de una cada 5 segundos
  quiere = Math.floor(t / paso);
  ensenarPrevia();
  if (pidiendo) return;
  pidiendo = true;
  try {
    await new Promise(r => setTimeout(r, asomada + 150 - performance.now()));   // un toque suelto en la barra es para saltar: ahí la foto sobra
    while (x?.v === v && !$('punta').hidden && !previas.has(quiere)) {
      const n = quiere;
      let u = '';
      try { const r = await fetch(`/fotograma/${v.id}?t=${(n * paso).toFixed(1)}`); if (r.ok) u = URL.createObjectURL(await r.blob()); } catch { /* sin foto queda la hora */ }
      if (x?.v !== v) { if (u) URL.revokeObjectURL(u); break; }
      previas.set(n, u);
      ensenarPrevia();
    }
  } finally { pidiendo = false; }
}
/** El cartel de encima de la barra: la hora, el momento marcado si lo hay, y la foto */
function asomarPunta(p: number) {
  const t = p * motor.dur, e = $('punta'), m = x?.v.marcas?.find(m => Math.abs(m.t - t) < motor.dur * .006);
  if (!x || !motor.dur) return;
  if (e.hidden) { e.hidden = false; asomada = performance.now(); }
  e.querySelector('span')!.textContent = m ? `${hora(m.t)} ${m.texto}` : hora(t);
  if (modo !== 'mini' && !sinImagen(x.v)) void pedirPrevia(t);
  e.style.left = `clamp(0px, calc(${p * 100}% - ${e.offsetWidth / 2}px), calc(100% - ${e.offsetWidth}px))`;
}
barra.oninput = () => { arrastrando = true; asomarPunta(Number(barra.value) / (motor.dur || 1)); pintar(); };
barra.onchange = () => { arrastrando = false; $('punta').hidden = true; $('fin').hidden = true; clearInterval(cuenta); frases.soltar(); motor.ir(Number(barra.value)); asomar(); };
barra.onpointermove = e => {
  if (e.pointerType === 'touch') return;   // con el dedo, solo al arrastrar
  const r = barra.getBoundingClientRect();
  asomarPunta(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
};
barra.onpointerleave = () => { $('punta').hidden = true; };

// ---- el móvil: bloqueo y gestos ----
let relojCandado: ReturnType<typeof setTimeout> | undefined;
/** Para verlo sin que un roce lo pare. Un toque enseña el botón de quitarlo */
function bloquear(si: boolean) {
  if ($('bloqueo').hidden === !si) return;
  $('bloqueo').hidden = !si;
  if (!si) return asomar();
  cerrarMenu();
  abrirFrases(false);
  clearTimeout(relojMando);
  cine.classList.add('solo');
  asomarCandado();
}
function asomarCandado() {
  const b = $('bloqueo').querySelector('button')!;
  b.hidden = false;
  clearTimeout(relojCandado);
  relojCandado = setTimeout(() => { b.hidden = true; }, 2500);
}
$('bloqueo').onclick = e => { if ((e.target as HTMLElement).closest('button')) bloquear(false); else asomarCandado(); };

let llena = false;
/** De lado avanza; arriba y abajo, brillo a la izquierda y volumen a la derecha; con dos dedos, llenar la pantalla */
function gestos(e: HTMLElement) {
  const dedos = new Map<number, { x: number; y: number }>();
  let de = { x: 0, y: 0, t: 0 }, que: '' | 'tiempo' | 'brillo' | 'volumen' | 'pellizco' | 'nada' = '', abertura = 0, a = 0;
  const entre = () => { const [p, q] = [...dedos.values()]; return Math.hypot(p.x - q.x, p.y - q.y); };
  e.addEventListener('pointerdown', ev => {
    if (!x) return;
    if (!dedos.size) {
      de = { x: ev.clientX, y: ev.clientY, t: motor.t };
      // desde el borde es Android quien manda: atrás y la barra de notificaciones
      que = ev.clientX < 24 || ev.clientX > innerWidth - 24 || ev.clientY < 40 || ev.clientY > innerHeight - 40 ? 'nada' : '';
    }
    dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (dedos.size === 2) { que = 'pellizco'; abertura = entre(); }
  });
  e.addEventListener('pointermove', ev => {
    if (!x || !dedos.has(ev.pointerId)) return;
    dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const dx = ev.clientX - de.x, dy = de.y - ev.clientY;
    if (!que) {
      if (Math.hypot(dx, dy) < 18) return;
      que = Math.abs(dx) > Math.abs(dy) ? 'tiempo' : sinImagen(x.v) || de.x > innerWidth / 2 ? 'volumen' : 'brillo';
      if (que !== 'tiempo') motor.nivel!(que, 0, true);
    }
    if (que === 'tiempo') {   // de lado a lado, minuto y medio
      a = Math.max(0, Math.min(motor.dur, de.t + dx / innerWidth * 90));
      const s = Math.round(a - de.t);
      decir(`${hora(a)} / ${s < 0 ? '−' : '+'}${Math.abs(s)} s`);
    } else if (que === 'brillo' || que === 'volumen') motor.nivel!(que, dy / innerHeight * 1.4, false);
  });
  const suelta = (ev: PointerEvent) => {
    if (!dedos.has(ev.pointerId)) return;
    if (que === 'pellizco' && dedos.size === 2 && !frases.abierta && x && !sinImagen(x.v)) {
      const k = entre() / abertura;
      if (k > 1.15 || k < .87) { llena = k > 1; motor.llenar?.(llena); decir(llena ? 'Llena la pantalla' : 'Imagen entera'); }
    }
    dedos.delete(ev.pointerId);
    if (que === 'tiempo' && ev.type === 'pointerup' && x) { $('fin').hidden = true; clearInterval(cuenta); frases.soltar(); motor.ir(a); }
    if (que === 'tiempo') que = 'nada';
  };
  e.addEventListener('pointerup', suelta);
  e.addEventListener('pointercancel', suelta);
}
if (movil) gestos($('toque'));

let ultimo = { cuando: 0, lado: 0 }, toque: ReturnType<typeof setTimeout> | undefined;
$('toque').addEventListener('click', e => {
  if (!menu.hidden) return cerrarMenu();
  if (!movil) return alternar();
  const lado = e.clientX < innerWidth * .35 ? -1 : e.clientX > innerWidth * .65 ? 1 : 0;
  clearTimeout(toque);
  if (Date.now() - ultimo.cuando < 320 && ultimo.lado === lado) { if (lado) { saltar(lado * 10); ultimo.cuando = Date.now(); } else { alternar(); ultimo.cuando = 0; } return; }
  ultimo = { cuando: Date.now(), lado };
  toque = setTimeout(() => { if (cine.classList.contains('solo')) asomar(); else if (!motor.parado && !frases.abierta) cine.classList.add('solo'); }, 320);
});
if (!movil) $('toque').addEventListener('dblclick', () => cambiarModo(modo === 'completa' ? 'normal' : 'completa'));
cine.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') asomar(); });
cine.addEventListener('pointerdown', e => { if ((e.target as HTMLElement).closest('.controles')) asomar(); });
cine.addEventListener('wheel', e => { if (!movil && !(e.target as HTMLElement).closest('#menu, #frases')) volumen(elVolumen() - Math.sign(e.deltaY) * .05); }, { passive: true });

addEventListener('keydown', e => {
  if (cine.hidden || e.ctrlKey || e.altKey || e.metaKey) return;
  const en = e.target as HTMLElement, tecla = e.key.toLowerCase();
  if (tecla === 'escape') { e.preventDefault(); atras(); return; }
  if (!x || en.matches('input[type=search]')) return;
  // dentro de un menú o de una barra, las flechas y el espacio son suyos
  if (en.matches('#menu input, #volumen input') && /^arrow|^ $/.test(tecla)) return;
  if (en.matches('button') && (tecla === ' ' || tecla === 'enter')) return;
  const hace: Record<string, () => void> = {
    ' ': alternar, k: alternar, arrowleft: () => saltar(-10), arrowright: () => saltar(10), arrowup: () => volumen(elVolumen() + .05), arrowdown: () => volumen(elVolumen() - .05),
    o: () => { if (!$('saltar').hidden) saltarIntro(); }, f: () => $('completa').click(), i: () => $('mini').click(), m: mudo, n: () => $('otro').click(), p: () => { if (!$('previa').hidden) anterior(); },
    s: () => { const s = x!.sub ? '' : x!.f.subs[0]?.id ?? ''; void ponerSub(1, s); decir(s ? 'Subtítulos puestos' : 'Sin subtítulos'); },
    l: () => $('verfrases').hidden ? decir('No tiene subtítulos') : $('verfrases').click(), r: () => void conFrases(() => frases.otraVez()), a: () => void conFrases(() => frases.mover(-1)), d: () => void conFrases(() => frases.mover(1)),
    '<': () => velocidad(Math.max(.5, x!.velocidad - .25)), '>': () => velocidad(Math.min(2, x!.velocidad + .25)),
  };
  if (hace[tecla]) { e.preventDefault(); hace[tecla](); asomar(); }
});
$('mini').hidden = $('completa').hidden = false;
motor.sonido(gustos.sonido ?? '');
if (movil) {
  $('completa').textContent = 'Girar';
  $('bloquear').hidden = false;
  // en la ventana pequeña de Android solo cabe la imagen: los botones los pone él
  Object.assign(window, { enPequeno: (si: boolean) => { cerrarMenu(); document.body.classList.toggle('pequeno', si); hacerSitio(); if (!si) asomar(); } });
} else {
  $('volumen').hidden = false;
  volumen(gustos.volumen, false);
  puente.alCambiarModo?.(m => { modo = m; pintarModo(); });
  navigator.mediaSession?.setActionHandler('nexttrack', () => $('otro').click());
  navigator.mediaSession?.setActionHandler('previoustrack', anterior);
}

import { capitulo, claveSerie, esAudio, hora, leerNombre, nombreDe, nombreIdioma, normal, siguiente } from '../logica/nombres';
import { enEl, leerSubs, type Frase } from '../logica/subtitulos';
import type { AppAtomic, AppId, EnLog, Ficha, Sub, Video } from '../logica/tipos';
import { CineMovil, CinePc, type Cine, type Oyente } from './cine';
import { $, boton, crear, opciones } from './dom';
import { gusto, gustos, intro, ponerIntro, recordar, recuerdo } from './memoria';
import { movil, puente, type Modo } from './puente';

const PLAY = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 1.5L14 8L3 14.5Z" fill="currentColor"/></svg>';
const PAUSA = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 2h3.5v12H3ZM9.5 2H13v12H9.5Z" fill="currentColor"/></svg>';
const ESTADOS: Record<string, string> = { curso: 'viendo', pendiente: 'pendiente', terminado: 'vista', abandonado: 'abandonada' };

interface Viendo { v: Video; f: Ficha; todos: Video[]; letras: Frase[]; letras2: Frase[]; sub: string; sub2: string; retraso: number; audio: number; velocidad: number }
let x: Viendo | null = null;
let modo: Modo = 'normal';
let turno = 0;
let hayApps: AppAtomic[] = [];
let alCerrar = () => {};
const barra = $<HTMLInputElement>('barra'), menu = $('menu'), cine = $('cine');

const oyente: Oyente = {
  cambia: () => pintar(),
  fin: () => acabar(),
  siguiente: () => $('otro').click(),
  error: t => { decir(t, true); if (movil && hay('convert')) decir(t + ' Prueba a pasarlo por Atomic Convert (menú Atomic).', true); },
  pistas: p => {
    if (!x) return;
    x.f = { ...x.f, audios: p.audios, subs: [...x.f.subs.filter(s => s.id.startsWith('fuera')), ...p.subs] };
    $('menus').querySelector<HTMLElement>('[data-menu=audio]')!.hidden = p.audios.length < 2;
    if (!x.sub) elegirSolo();
  },
  letra: t => { if (x?.sub.startsWith('dentro')) poner('letra1', t); },
};
const motor: Cine = movil ? new CineMovil(oyente) : new CinePc($<HTMLVideoElement>('video'), oyente);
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
  if (x && !esAudio(x.v) && !motor.parado && menu.hidden && $('fin').hidden && !dentro && !arrastrando) cine.classList.add('solo');
}

// ---- abrir y cerrar ----
export const viendo = () => x?.v ?? null;
export async function ver(v: Video, todos: Video[], volver: () => void) {
  const n = ++turno;
  guardar();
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
  ponerPortada(v);
  asomar();
  let f: Ficha;
  try { f = await puente.mirar(v.id); } catch (e) { if (n === turno) { cerrar(); throw e; } return; }
  if (n !== turno) return;
  const r = recuerdo(v), audio = r?.audio && (movil || r.audio < f.audios.length) ? r.audio : 0;
  x = { v, f, todos, letras: [], letras2: [], sub: '', sub2: '', retraso: r?.retraso ?? 0, audio, velocidad: 1 };
  const desde = r && !r.visto && r.t > 15 && r.t < (f.dur || Infinity) - 5 ? r.t : 0;
  motor.velocidad(1);
  motor.volumen(gustos.volumen);
  motor.abrir(v, f, desde, audio);
  if (desde) decir('Sigues en ' + hora(desde));
  $('otro').hidden = !siguiente(v, todos);
  $('mini').hidden = movil && esAudio(v);
  $('punta').querySelector('img')!.hidden = true;
  $('menus').querySelector<HTMLElement>('[data-menu=audio]')!.hidden = f.audios.length < 2;
  $('menus').querySelector('[data-menu=velocidad]')!.textContent = '1×';
  $('menus').querySelector<HTMLElement>('[data-menu=intro]')!.hidden = !claveSerie(v);
  introSaltada = false;
  olvidarPrevias();
  $('marcas').replaceChildren(...(v.marcas ?? []).map(m => { const i = crear('i'); i.style.left = m.t / f.dur * 100 + '%'; return i; }));
  if ('mediaSession' in navigator && !movil) navigator.mediaSession.metadata = new MediaMetadata({ title: nombreDe(v), artist: 'Atomic Player' });
  elegirSolo();
  void puente.apps().then(a => { hayApps = a; }, () => {});
  vigilarSubs(n);
}
/** En los audios, la carátula (o el dibujo del sonido) y el título en grande */
function ponerPortada(v: Video) {
  const e = $('portada'), i = e.querySelector('img')!, n = turno;
  cine.classList.toggle('sonido', esAudio(v));
  e.hidden = !esAudio(v);
  i.hidden = true;
  if (e.hidden) return;
  e.querySelector('p')!.textContent = nombreDe(v);
  i.onload = () => { if (n === turno) i.hidden = false; };
  void puente.miniatura(v.id).then(() => { if (n === turno) i.src = '/foto/' + v.id; }, () => {});
}
/** Una canción se oye entera cada vez; un pódcast o un audiolibro sí sigue donde ibas */
const corto = (v: Video, dur: number) => esAudio(v) && dur < 900;
export function cerrar() {
  turno++;
  guardar();
  x = null;
  motor.cerrar();
  if (modo !== 'normal') cambiarModo('normal');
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
  recordar(x.v, { t, dur, visto: t >= dur * .94, audio: x.audio, retraso: x.retraso });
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
  if (!id || delMotor) return;
  const espera = setTimeout(() => decir('Leyendo los subtítulos…', true), 700);
  try {
    const l = leerSubs(await puente.sub(y.v.id, id));
    if (n !== turno || (cual === 1 ? y.sub : y.sub2) !== id) return;
    if (!l.length) throw Error('Esos subtítulos están vacíos.');
    if (cual === 1) y.letras = l; else y.letras2 = l;
    $('dicho').hidden = true;
    pintar();
  } catch (e) { if (n === turno) decir((e as Error).message, true); } finally { clearTimeout(espera); }
}
export function anadirSub(s: Sub, poner: boolean = true) {
  if (!x) return;
  if (!x.f.subs.some(y => y.id === s.id)) x.f.subs.unshift(s);
  if (poner) void ponerSub(1, s.id);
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
  if (!x.sub.startsWith('dentro') || !motor.dentro) poner('letra1', enEl(x.letras, motor.t - x.retraso));
  poner('letra2', enEl(x.letras2, motor.t - x.retraso));
  mirarIntro();
}

// ---- la intro ----
let introSaltada = false;
function saltarIntro() { const i = x && intro(claveSerie(x.v)); if (!i) return; introSaltada = true; motor.ir(i.a); decir('Intro saltada'); }
function mirarIntro() {
  const i = intro(claveSerie(x!.v)), t = motor.t, esta = !!i && i.a > i.de && !arrastrando && t >= i.de && t < i.a - 1;
  if (esta && i.sola && !introSaltada && !motor.parado && !motor.cargando) return saltarIntro();
  $('saltar').hidden = !esta;
}
let pintado = 0;   // con doce veces por segundo sobra, y gasta menos batería
(function vuelta(ya: number) { if (x && !motor.parado && ya - pintado > 80) { pintado = ya; pintar(); } requestAnimationFrame(vuelta); })(0);

let cuenta: ReturnType<typeof setInterval> | undefined;
function acabar() {
  if (!x) return;
  const { v, todos } = x, sig = siguiente(v, todos), g = $('fin').lastElementChild!, h = $('fin').querySelector('h2')!;
  if (!corto(v, motor.dur)) recordar(v, { t: motor.dur, dur: motor.dur, visto: true });
  if (sig && esAudio(v)) return void ir(sig);   // la música no espera
  clearInterval(cuenta);
  g.replaceChildren();
  const quitar = () => { clearInterval(cuenta); $('fin').hidden = true; };
  if (sig) {
    let quedan = 8;
    const va = () => { quitar(); void ir(sig); };
    const pinta = () => { h.textContent = `Siguiente en ${quedan}: ${nombreDe(sig)}`; };
    pinta();
    cuenta = setInterval(() => { if (--quedan <= 0) va(); else pinta(); }, 1000);
    g.append(boton('Ver ya', va), boton('Ahora no', () => { quitar(); }));
  } else h.textContent = 'Se acabó';
  if (!sig) g.append(boton('Otra vez', () => { quitar(); motor.ir(0); motor.play(); }));
  if (hay('log') && !v.titulo && !esAudio(v)) g.append(boton('Apuntar en Atomic Log', () => { clearInterval(cuenta); void pasar('log'); }));
  g.append(boton('Volver', cerrar));
  $('fin').hidden = false;
  cine.classList.remove('solo');
}
const ir = (v: Video) => ver(v, x!.todos, alCerrar).catch(e => decir(e.message, true));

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
      const mueve = (d: number) => { y.retraso = Math.round((y.retraso + d) * 100) / 100; cuanto.textContent = `${y.retraso > 0 ? '+' : ''}${String(y.retraso).replace('.', ',')} s`; guardar(); pintar(); };
      mueve(0);
      g.append(boton('Antes', () => mueve(-.25)), cuanto, boton('Después', () => mueve(.25)));
      f.append(crear('legend', '', 'Si no cuadran'), g);
      menu.append(f);
    }
    const g = crear('div', 'grupo');
    g.append(boton('Cargar un archivo', () => void puente.cargarSub().then(s => { if (s) anadirSub(s); }, e => decir(e.message, true))));
    if (hay('sub') && !esAudio(y.v)) g.append(boton('Crearlos con Atomic Sub', () => void pasar('sub')));
    menu.append(g);
  } else if (cual === 'audio') menu.append(opciones('Audio', 'audio', y.f.audios.map(a => [String(a.n), [a.idioma ? nombreIdioma(a.idioma) : `Pista ${a.n + 1}`, a.titulo].filter(Boolean).join(' / ')]), String(y.audio), v => { y.audio = Number(v); motor.audio(y.audio); guardar(); }));
  else if (cual === 'intro') {
    const serie = claveSerie(y.v), i = intro(serie), g = crear('div', 'grupo');
    const marcar = (n: { de: number; a: number }) => { introSaltada = true; ponerIntro(serie, { ...intro(serie), ...n }); abrirMenu('intro'); pintar(); };
    menu.append(crear('h3', '', 'La intro de ' + leerNombre(y.v.nombre).titulo), crear('p', '', 'Márcala una vez y vale para todos sus episodios.'));
    g.append(boton(`Empieza aquí${i ? ' / ' + hora(i.de) : ''}`, () => marcar({ de: motor.t, a: i && i.a > motor.t ? i.a : 0 })),
      boton(`Acaba aquí${i?.a ? ' / ' + hora(i.a) : ''}`, () => marcar({ de: i && i.de < motor.t ? i.de : 0, a: motor.t })));
    menu.append(g);
    if (i?.a) menu.append(opciones('Cuando llegue', 'intro', [['', 'Enseñar un botón'], ['sola', 'Saltarla sola']], i.sola ? 'sola' : '', v => ponerIntro(serie, { ...intro(serie)!, sola: !!v })));
    if (i) menu.append(boton('Quitar la marca', () => { ponerIntro(serie, null); abrirMenu('intro'); pintar(); }));
  } else if (cual === 'velocidad') menu.append(opciones('Velocidad', 'velocidad', [.5, .75, 1, 1.25, 1.5, 1.75, 2].map(v => [String(v), String(v).replace('.', ',') + '×']), String(y.velocidad), v => velocidad(Number(v))));
  else {
    menu.append(crear('h3', '', 'Pasárselo a otra app'));
    const g = crear('div', 'grupo');
    const HACE: [AppId, string][] = [['sub', 'Subtitular con Sub'], ['convert', 'Convertir con Convert'], ['send', 'Mandar con Send'], ['log', 'Apuntar en Log'], ['french', 'Abrir French']];
    g.append(...HACE.filter(([a]) => hay(a) && !(a === 'log' && y.v.titulo) && !(esAudio(y.v) && (a === 'log' || a === 'sub'))).map(([a, t]) => boton(t, () => void pasar(a))));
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
  for (const b of $('menus').querySelectorAll<HTMLElement>('[data-menu]')) b.setAttribute('aria-expanded', String(b.dataset.menu === cual));
}
export function resumenLog(v: Video, l: EnLog[]): string {
  if (v.titulo || esAudio(v)) return '';
  const t = leerNombre(v.nombre), tipo = t.episodio === undefined ? 'peli' : 'serie';
  const f = l.find(f => f.tipo === tipo && normal(f.titulo) === normal(t.titulo) && (!f.anio || !t.anio || Math.abs(f.anio - t.anio) <= 1));
  if (!f) return '';
  const va = f.tipo === 'serie' && f.estado === 'curso' && f.avance ? `, vas por ${capitulo({ titulo: '', temporada: f.temporada ?? 1, episodio: f.avance })}` : '';
  return `En Atomic Log: ${ESTADOS[f.estado] ?? f.estado}${va}${f.nota ? `, le pusiste un ${f.nota}` : ''}`;
}
function cerrarMenu() { menu.hidden = true; for (const b of $('menus').querySelectorAll('[data-menu]')) b.setAttribute('aria-expanded', 'false'); asomar(); }
function velocidad(v: number) { x!.velocidad = v; motor.velocidad(v); $('menus').querySelector('[data-menu=velocidad]')!.textContent = String(v).replace('.', ',') + '×'; }
const letra = () => { cine.dataset.letra = gustos.letra; };
letra();

// ---- mandos ----
const alternar = () => { if (!x) return; if (motor.parado) { $('fin').hidden = true; clearInterval(cuenta); motor.play(); } else motor.pausa(); };
const saltar = (s: number) => { if (!x) return; $('fin').hidden = true; clearInterval(cuenta); motor.ir(motor.t + s); decir((s > 0 ? '+' : '−') + Math.abs(s) + ' s'); asomar(); };
function volumen(v: number, dilo = true) {
  v = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  gusto({ volumen: v });
  motor.volumen(v);
  const e = $('volumen').querySelector('input')!;
  e.value = String(v);
  e.parentElement!.style.setProperty('--p', v * 100 + '%');
  if (dilo) decir(`Volumen ${Math.round(v * 100)}`);
}
let antesMudo = 1;
const mudo = () => { if (gustos.volumen) { antesMudo = gustos.volumen; volumen(0); } else volumen(antesMudo); };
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
}
/** Atrás, por pasos: el menú, la pantalla completa, el vídeo. false si ya no hay nada que cerrar */
export function atras(): boolean {
  if (!menu.hidden) cerrarMenu(); else if (modo !== 'normal') cambiarModo('normal'); else if (!cine.hidden) cerrar(); else return false;
  return true;
}

$('volver').onclick = cerrar;
$('dale').onclick = alternar;
$('atras').onclick = () => saltar(-10);
$('alante').onclick = () => saltar(10);
$('otro').onclick = () => { const s = x && siguiente(x.v, x.todos); if (s) void ir(s); };
$('mini').onclick = () => movil ? puente.cine!('mini') : cambiarModo(modo === 'mini' ? 'normal' : 'mini');
$('completa').onclick = () => movil ? puente.cine!('girar') : cambiarModo(modo === 'completa' ? 'normal' : 'completa');
$('mudo').onclick = mudo;
$('saltar').onclick = saltarIntro;
$('volumen').querySelector('input')!.oninput = e => volumen(Number((e.target as HTMLInputElement).value), false);
$('menus').addEventListener('click', e => {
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
    await new Promise(r => setTimeout(r, asomada + 150 - performance.now()));   // un toque suelto en la barra es para saltar: ahí la foto solo le quitaría sitio al vídeo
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
  if (modo !== 'mini' && !esAudio(x.v)) void pedirPrevia(t);
  e.style.left = `clamp(0px, calc(${p * 100}% - ${e.offsetWidth / 2}px), calc(100% - ${e.offsetWidth}px))`;
}
barra.oninput = () => { arrastrando = true; asomarPunta(Number(barra.value) / (motor.dur || 1)); pintar(); };
barra.onchange = () => { arrastrando = false; $('punta').hidden = true; $('fin').hidden = true; clearInterval(cuenta); motor.ir(Number(barra.value)); asomar(); };
barra.onpointermove = e => {
  if (e.pointerType === 'touch') return;   // con el dedo, solo al arrastrar
  const r = barra.getBoundingClientRect();
  asomarPunta(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
};
barra.onpointerleave = () => { $('punta').hidden = true; };

let ultimo = { cuando: 0, lado: 0 }, toque: ReturnType<typeof setTimeout> | undefined;
$('toque').addEventListener('click', e => {
  if (!menu.hidden) return cerrarMenu();
  if (!movil) return alternar();
  const lado = e.clientX < innerWidth * .35 ? -1 : e.clientX > innerWidth * .65 ? 1 : 0;
  clearTimeout(toque);
  if (Date.now() - ultimo.cuando < 320 && ultimo.lado === lado) { if (lado) { saltar(lado * 10); ultimo.cuando = Date.now(); } else { alternar(); ultimo.cuando = 0; } return; }
  ultimo = { cuando: Date.now(), lado };
  toque = setTimeout(() => { if (cine.classList.contains('solo')) asomar(); else if (!motor.parado) cine.classList.add('solo'); }, 320);
});
if (!movil) $('toque').addEventListener('dblclick', () => cambiarModo(modo === 'completa' ? 'normal' : 'completa'));
cine.addEventListener('pointermove', e => { if (e.pointerType !== 'touch') asomar(); });
cine.addEventListener('pointerdown', e => { if ((e.target as HTMLElement).closest('.controles')) asomar(); });
cine.addEventListener('wheel', e => { if (!movil && !(e.target as HTMLElement).closest('#menu')) volumen(gustos.volumen - Math.sign(e.deltaY) * .05); }, { passive: true });

addEventListener('keydown', e => {
  if (cine.hidden || e.ctrlKey || e.altKey || e.metaKey) return;
  const en = e.target as HTMLElement, tecla = e.key.toLowerCase();
  if (tecla === 'escape') { e.preventDefault(); atras(); return; }
  if (!x) return;
  // dentro de un menú o de una barra, las flechas y el espacio son suyos
  if (en.matches('#menu input, #volumen input') && /^arrow|^ $/.test(tecla)) return;
  if (en.matches('button') && (tecla === ' ' || tecla === 'enter')) return;
  const hace: Record<string, () => void> = {
    ' ': alternar, k: alternar, arrowleft: () => saltar(-10), arrowright: () => saltar(10), arrowup: () => volumen(gustos.volumen + .05), arrowdown: () => volumen(gustos.volumen - .05),
    o: () => { if (!$('saltar').hidden) saltarIntro(); }, f: () => $('completa').click(), i: () => $('mini').click(), m: mudo, n: () => $('otro').click(),
    s: () => { const s = x!.sub ? '' : x!.f.subs[0]?.id ?? ''; void ponerSub(1, s); decir(s ? 'Subtítulos puestos' : 'Sin subtítulos'); },
    '<': () => velocidad(Math.max(.5, x!.velocidad - .25)), '>': () => velocidad(Math.min(2, x!.velocidad + .25)),
  };
  if (hace[tecla]) { e.preventDefault(); hace[tecla](); asomar(); }
});
$('mini').hidden = $('completa').hidden = false;
if (movil) {
  $('completa').textContent = 'Girar';
  // en la ventana pequeña de Android solo cabe la imagen: los botones los pone él
  Object.assign(window, { enPequeno: (si: boolean) => { cerrarMenu(); document.body.classList.toggle('pequeno', si); if (!si) asomar(); } });
} else {
  $('volumen').hidden = false;
  volumen(gustos.volumen, false);
  puente.alCambiarModo?.(m => { modo = m; pintarModo(); });
  navigator.mediaSession?.setActionHandler('nexttrack', () => $('otro').click());
}

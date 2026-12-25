import { agrupar, capitulo, hora, leerNombre, nombreDe, normal, siguiente, type Serie } from '../logica/nombres';
import { ORIGEN, ORIGENES, type EnLog, type Origen, type Video } from '../logica/tipos';
import { $, avisar, boton, crear, opciones } from './dom';
import { aMedias, apuntarLeida, clave, esMusica, gusto, lasListas, leida, olvidar, ponerLista, recuerdo } from './memoria';
import { NOVEDADES } from './novedades';
import { movil, puente, type Novedad } from './puente';
import { anadirSub, atras as atrasEnCine, decir, resumenLog, ver, viendo } from './reproductor';

const DE_UNA = 60;
let videos: Video[] = [], log: EnLog[] = [];
let filtro: Origen | 'todo' | 'audios' = 'todo', enseno = DE_UNA, serie = '';
const peso = (b: number) => b >= 1e9 ? `${(b / 1e9).toFixed(1).replace('.', ',')} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`;
const fallar = (e: Error) => { if (viendo()) decir(e.message, true); else { avisar(e.message); $('aviso').scrollIntoView({ block: 'nearest' }); } };
const abrir = (v: Video, lista: Video[] | null = null) => { avisar(); const y = scrollY; void ver(v, videos, () => { pintar(); scrollTo(0, y); void cargar(); }, lista).catch(fallar); };

// ---- las fotos, solo de lo que se ve ----
const ojo = new IntersectionObserver(l => { for (const x of l) if (x.isIntersecting) { ojo.unobserve(x.target); void ponerFoto(x.target as HTMLElement); } }, { rootMargin: '300px' });
const duraciones = new Map<string, number>();
async function ponerFoto(e: HTMLElement) {
  const id = e.dataset.id!, img = e.querySelector('img')!;
  try {
    const dur = duraciones.get(id) || await puente.miniatura(id);
    if (dur) { duraciones.set(id, dur); const d = e.querySelector('.dur'); if (d) d.textContent = hora(dur); }
    img.src = '/foto/' + id;
    await img.decode();
    e.classList.add('confoto');
  } catch { /* sin foto se queda en negro, que también vale */ }
}

/** Por dónde seguir una serie: el que dejaste a medias, el que va detrás del último que viste o el primero sin ver */
function leToca(s: Serie): Video {
  const ultimo = s.videos.filter(recuerdo).sort((a, b) => recuerdo(b)!.cuando - recuerdo(a)!.cuando)[0], r = ultimo && recuerdo(ultimo);
  return (r && (r.visto ? siguiente(ultimo, s.videos) : ultimo)) || s.videos.find(v => !recuerdo(v)?.visto) || s.videos[0];
}
function casillaSerie(s: Serie) {
  const toca = leToca(s), e = crear('article', 'casilla serie'), trama = crear('div', 'trama'), img = crear('img'), h = crear('h3'), b = crear('button', 'dale'), vistos = s.videos.filter(v => recuerdo(v)?.visto).length;
  e.dataset.id = toca.id;
  img.alt = '';
  trama.append(img);
  b.type = 'button';
  b.append(crear('span', 'banda', s.titulo));
  b.onclick = () => abrirSerie(s.clave);
  h.append(b);
  const pie = crear('p', 'datos');
  if (vistos === s.videos.length) pie.append(crear('span', 'visto', 'Vista'));
  pie.append(crear('span', 'banda', `${s.videos.length} episodios` + (vistos && vistos < s.videos.length ? ` / te quedan ${s.videos.length - vistos}` : '')));
  const l = resumenLog(toca, log);
  if (l) pie.append(crear('span', 'banda enlog', l.replace('En Atomic Log: ', 'Log: ')));
  e.append(trama, h, pie);
  ojo.observe(e);
  return e;
}
function abrirSerie(clave: string) {
  serie = clave;
  enseno = DE_UNA;
  pintar();
  $('biblioteca').scrollIntoView({ block: 'start' });
  (clave ? $('serie').querySelector('button') : $('busca'))?.focus({ preventScroll: true });
}

// ---- tus listas de música ----
let lista = '', elijo: { antes: string; claves: string[] } | null = null;   // la abierta, y la que se está haciendo
const canciones = (claves: string[]) => { const m = new Map(videos.filter(esMusica).map(v => [clave(v), v])); return claves.flatMap(k => m.get(k) ?? []); };
function abrirLista(nombre: string) { lista = nombre; serie = ''; enseno = DE_UNA; pintar(); $('biblioteca').scrollIntoView({ block: 'start' }); }
function elegir(antes: string | null) {
  elijo = antes === null ? null : { antes, claves: [...lasListas().find(l => l.nombre === antes)?.claves ?? []] };
  $('elijo').querySelector('input')!.value = antes ?? '';
  $<HTMLInputElement>('busca').value = '';
  if (elijo) lista = serie = '';
  avisar();
  enseno = DE_UNA;
  pintar();
}
$('elijo').onsubmit = e => {
  e.preventDefault();
  const nombre = $('elijo').querySelector('input')!.value.trim(), { antes, claves } = elijo!;
  if (!nombre) return avisar('Ponle un nombre a la lista.');
  if (!claves.length) return avisar('Toca las canciones que quieras meter.');
  if (nombre !== antes && lasListas().some(l => l.nombre === nombre)) return avisar('Ya tienes una lista con ese nombre.');
  ponerLista(nombre, claves, antes || nombre);
  elijo = null;
  avisar();
  abrirLista(nombre);
};
function pintarListas(salen: Video[]) {
  const hay = videos.some(esMusica), l = lasListas().find(l => l.nombre === lista), n = elijo?.claves.length ?? 0, [guardar, todas, cancelar] = $('elijo').querySelectorAll('button');
  $('listas').hidden = !hay || !!l || !!elijo || !!serie || (filtro !== 'audios' && !lasListas().length && videos.some(v => !esMusica(v)));
  $('listas').replaceChildren(...lasListas().map(l => boton(`${l.nombre} / ${canciones(l.claves).length}`, () => abrirLista(l.nombre))), boton('Nueva lista', () => elegir('')));
  $('elijo').hidden = !elijo;
  guardar.textContent = `Guardar ${n}`;
  todas.onclick = () => { elijo!.claves = [...new Set([...elijo!.claves, ...salen.map(clave)])]; pintar(); };
  cancelar.onclick = () => { const a = elijo!.antes; elegir(null); if (a) abrirLista(a); };
  $('lista').hidden = !l;
  if (!l) return;
  const suyas = canciones(l.claves), borrar = boton('Borrar', () => { if (borrar.textContent === 'Borrar') { borrar.textContent = '¿Seguro?'; return; } ponerLista(l.nombre, null); abrirLista(''); });
  $('lista').querySelector('h3')!.textContent = l.nombre;
  $('lista').lastElementChild!.replaceChildren(boton('← Todo', () => abrirLista('')), ...(suyas.length ? [boton('Poner', () => { gusto({ azar: false }); abrir(suyas[0], suyas); }), boton('Al azar', () => { gusto({ azar: true }); abrir(suyas[Math.floor(Math.random() * suyas.length)], suyas); })] : []), boton('Cambiar', () => elegir(l.nombre)), borrar);
}

function casilla(v: Video, seguir = false) {
  const e = crear('article', 'casilla'), trama = crear('div', 'trama'), img = crear('img'), h = crear('h3'), b = crear('button', 'dale'), r = recuerdo(v), dur = v.dur || duraciones.get(v.id) || r?.dur || 0;
  e.dataset.id = v.id;
  img.alt = '';
  trama.append(img);
  b.type = 'button';
  b.append(crear('span', 'banda', nombreDe(v)));
  b.onclick = () => abrir(v, lista && !seguir ? canciones(lasListas().find(l => l.nombre === lista)!.claves) : null);
  if (elijo && !seguir) {
    const k = clave(v), i = elijo.claves.indexOf(k);
    b.setAttribute('aria-pressed', String(i >= 0));
    e.classList.toggle('elegida', i >= 0);
    if (i >= 0) e.append(crear('span', 'quitar puesto', String(i + 1)));
    b.onclick = () => { elijo!.claves = i >= 0 ? elijo!.claves.filter(z => z !== k) : [...elijo!.claves, k]; pintar(); $('biblioteca').querySelector<HTMLElement>(`[data-id="${CSS.escape(v.id)}"] .dale`)?.focus({ preventScroll: true }); };
  }
  h.append(b);
  const pie = crear('p', 'datos'), linea = crear('span', 'banda');
  if (seguir && r) linea.append(`Quedan ${hora(r.dur - r.t)}`);
  else linea.append(crear('span', 'dur', dur ? hora(dur) : ''), ` ${ORIGEN[v.origen]} / ${peso(v.bytes)}`);
  pie.append(linea);
  if (r?.visto) pie.prepend(crear('span', 'visto', 'Visto'));
  const l = resumenLog(v, log);
  if (l && !seguir) pie.append(crear('span', 'banda enlog', l.replace('En Atomic Log: ', 'Log: ')));
  e.append(trama, h, pie);
  if (aMedias(v)) { const i = crear('i', 'linea'); i.style.width = r!.t / r!.dur * 100 + '%'; e.append(i); }
  if (seguir) { const q = boton('Quitar', () => { olvidar(v); pintar(); }); q.classList.add('quitar'); q.setAttribute('aria-label', 'Quitar de Seguir viendo: ' + nombreDe(v)); e.append(q); }
  ojo.observe(e);
  return e;
}

function pintar() {
  if (viendo()) return;
  const medias = videos.filter(aMedias).sort((a, b) => recuerdo(b)!.cuando - recuerdo(a)!.cuando).slice(0, 6);
  $('seguir').hidden = !medias.length || !!elijo;
  $('seguir').lastElementChild!.replaceChildren(...medias.map(v => casilla(v, true)));

  const con = ORIGENES.filter(o => videos.some(v => v.origen === o)), busca = normal($<HTMLInputElement>('busca').value);
  const audios = videos.filter(esMusica).length, mezcla = audios > 0 && audios < videos.length;
  if (filtro === 'audios' ? !mezcla : filtro !== 'todo' && !con.includes(filtro)) filtro = 'todo';
  if (!lasListas().some(l => l.nombre === lista)) lista = '';
  $('biblioteca').hidden = !videos.length;
  const o = opciones('', 'origen', [['todo', `Todo ${videos.length}`], ...(mezcla ? [['audios', `Canciones ${audios}`] as [string, string]] : []), ...con.map(o => [o, `${ORIGEN[o]} ${videos.filter(v => v.origen === o).length}`] as [string, string])], filtro, v => { filtro = v as Origen; enseno = DE_UNA; serie = lista = ''; pintar(); });
  const teniaFoco = $('origenes').contains(document.activeElement);
  $('origenes').replaceChildren(...o.lastElementChild!.children);
  if (teniaFoco) $('origenes').querySelector<HTMLElement>(':checked')?.focus();
  $('origenes').hidden = (con.length < 2 && !mezcla) || !!elijo || !!lista;
  const suyas = lista ? canciones(lasListas().find(l => l.nombre === lista)!.claves) : null;
  const van = (suyas ?? videos).filter(v => (elijo ? esMusica(v) : suyas || filtro === 'todo' || (filtro === 'audios' ? esMusica(v) : v.origen === filtro)) && (!busca || normal(`${nombreDe(v)} ${v.nombre} ${v.carpeta}`).includes(busca)));
  if (elijo) van.sort((a, b) => a.carpeta.localeCompare(b.carpeta, 'es') || a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  else if (filtro === 'todo' && !suyas) van.sort((a, b) => Number(esMusica(a)) - Number(esMusica(b)));   // los vídeos primero: canciones suele haber muchas
  const todas = agrupar(van), dentro = todas.find((x): x is Serie => 'videos' in x && x.clave === serie);
  if (!dentro) serie = '';
  pintarListas(van);
  const salen = dentro ? dentro.videos : todas, cabeza = $('serie');
  cabeza.hidden = !dentro;
  if (dentro) {
    const toca = leToca(dentro), dale = cabeza.lastElementChild as HTMLButtonElement;
    cabeza.querySelector('h3')!.textContent = dentro.titulo;
    dale.textContent = `${aMedias(toca) ? 'Seguir' : 'Ver'} ${capitulo(leerNombre(toca.nombre))}`;
    dale.onclick = () => abrir(toca);
  }
  $('biblioteca').querySelector('.casillas')!.replaceChildren(...salen.slice(0, enseno).map(x => 'videos' in x ? casillaSerie(x) : casilla(x)));
  const nada = $('biblioteca').querySelector<HTMLElement>('.nada')!;
  nada.hidden = !!van.length;
  nada.firstElementChild!.textContent = 'No hay ninguno que se llame así.';
  $('mas').hidden = salen.length <= enseno;
}

// ---- las otras apps ----
/** Pegar un enlace solo sale si está Atomic Download, que es quien lo baja */
const mirarApps = async () => { $('enlace').hidden = !(await puente.apps()).some(a => a.id === 'download' && a.esta); };

$('enlace').onsubmit = e => {
  e.preventDefault();
  const i = $<HTMLInputElement>('url'), enlaces = i.value.match(/https?:\/\/\S+/g);
  if (!enlaces) return avisar('Pega un enlace que empiece por https://');
  void puente.pasar('download', null, enlaces.join(' ')).then(t => { i.value = ''; avisar(t); }, fallar);
};

// ---- cargar ----
let cargando = false, permiso = true;
async function cargar() {
  if (cargando) return;
  cargando = true;
  try {
    const [b, l] = await Promise.all([puente.biblioteca(), puente.enLog?.().catch(() => []) ?? []]);
    const antes = JSON.stringify([videos, log]);
    videos = b.videos.sort((x, y) => y.fecha - x.fecha);
    log = l;
    permiso = b.permiso;
    $('permiso').hidden = permiso && b.audios !== false;
    $('permiso').querySelector('h2')!.textContent = permiso ? 'No veo tu música' : 'No veo tus vídeos';
    pintarCarpetas(b.carpetas);
    if (JSON.stringify([videos, log]) !== antes) pintar();   // si no hay nada nuevo no se mueve nada
    $('intro').textContent = !videos.length && permiso ? 'Aún no tienes nada por aquí. Abre un vídeo o un audio, o baja algo con Atomic Download y saldrá solo.' : 'Tus vídeos y tu música, con lo de tus apps Atomic, en un sitio. No sale nada de tu aparato.';
  } catch (e) { fallar(e as Error); } finally { cargando = false; }
}
function pintarCarpetas(c: string[]) {
  if (!puente.anadirCarpeta) return;
  $('carpetas').hidden = false;
  $('carpetas').querySelector('ul')!.replaceChildren(...(c.length ? c.map(r => { const li = crear('li'); li.append(crear('p', '', r), boton('Quitar', () => void puente.quitarCarpeta!(r).then(cargar, fallar))); return li; })
    : [Object.assign(crear('li'), { textContent: 'Ya miro en Vídeos, en Música, en Descargas y en las de tus apps Atomic. Añade otra si guardas pelis en más sitios.' })]));
}
const recibir = (l: Video[]) => { if (!l.length) return; for (const v of l) if (!videos.some(x => x.id === v.id)) videos.push(v); abrir(l[0]); };
const abiertos = () => void puente.abiertos().then(recibir, fallar);

$('abrir').onclick = () => void puente.elegir().then(recibir, fallar);
$('busca').oninput = () => { enseno = DE_UNA; pintar(); };
$('serie').querySelector('button')!.onclick = () => abrirSerie('');
$('mas').onclick = () => { enseno += DE_UNA; pintar(); };
$('anadir').onclick = () => void puente.anadirCarpeta!().then(s => { if (s) void cargar(); }, fallar);
$('permiso').querySelector('button')!.onclick = () => void puente.pedirPermiso!().then(() => cargar(), fallar);
puente.alLlegar(abiertos);
let mirado = Date.now();
const volver = () => { if (Date.now() - mirado > 2000 && !viendo()) { mirado = Date.now(); void cargar(); void mirarApps(); } };
addEventListener('focus', volver);
document.addEventListener('visibilitychange', () => { if (!document.hidden) volver(); });
const atras = () => { if (atrasEnCine()) return true; if (elijo) { elegir(null); return true; } if (lista) { abrirLista(''); return true; } if (!serie) return false; abrirSerie(''); return true; };
addEventListener('keydown', e => { if (e.key === 'Escape' && !viendo() && !e.defaultPrevented) atras(); });
Object.assign(window, { atras });   // el botón de atrás de Android

if (puente.registrar) {
  let dentro = 0;
  const soltar = (x: boolean) => { $('soltar').hidden = !x; if (!x) dentro = 0; };
  addEventListener('dragenter', e => { if (e.dataTransfer?.types.includes('Files')) { dentro++; soltar(true); } });
  addEventListener('dragleave', () => { if (--dentro <= 0) soltar(false); });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', async e => {
    e.preventDefault();
    soltar(false);
    const llegan: Video[] = [];
    for (const f of [...e.dataTransfer?.files ?? []]) try {
      const r = await puente.registrar!(f);
      if (r.video) llegan.push(r.video);
      else if (r.sub) { if (viendo()) anadirSub(r.sub); else throw Error('Abre primero el vídeo y suelta los subtítulos encima.'); }
    } catch (x) { fallar(x as Error); }
    recibir(llegan);
  });
}

async function arrancar() {
  document.documentElement.classList.toggle('movil', movil);
  $('tirador').hidden = movil;
  await Promise.all([cargar(), mirarApps().catch(() => {})]);
  document.body.dataset.listo = 'si';
  abiertos();
  contarNovedades();
  puente.alHaberNovedad?.(pintarNovedad);
  const mirar = () => void puente.novedad().then(pintarNovedad, () => {});
  mirar();
  if (movil) setInterval(mirar, 6 * 3600e3);   // en el ordenador avisa la propia app
}
function pintarNovedad(n: Novedad | null) {
  $('novedad').hidden = !n;
  if (!n) return;
  $('novedad').firstElementChild!.textContent = `Hay versión nueva: ${n.version}` + (n.sola ? '. Se instala sola al cerrar' : '');
  const b = boton(movil ? 'Bajar' : 'Actualizar', () => {
    b.disabled = true;
    b.textContent = movil ? 'Abriendo…' : 'Actualizando…';
    void puente.actualizar(n.url).catch(fallar).then(() => { b.disabled = false; b.textContent = movil ? 'Bajar' : 'Actualizar'; });
  });
  $('novedad').lastElementChild!.replaceWith(b);
}
/** Tras actualizar, una sola vez. A quien la acaba de instalar no: para él todo es nuevo */
function contarNovedades() {
  const ultima = NOVEDADES[0].n, vista = leida();
  if (!vista) return apuntarLeida(ultima);
  const lineas = NOVEDADES.filter(x => x.n > vista).slice(0, 3).flatMap(x => (movil ? x.movil : x.pc) ?? []);
  if (!lineas.length) return;
  $('nuevo').querySelector('ul')!.replaceChildren(...lineas.map(t => crear('li', '', t)));
  $('nuevo').querySelector('button')!.onclick = () => { apuntarLeida(ultima); $('nuevo').hidden = true; };
  $('nuevo').hidden = false;
}
void arrancar();

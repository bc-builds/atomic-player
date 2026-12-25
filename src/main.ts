import { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, screen, session, shell, type Rectangle } from 'electron';
import { randomBytes } from 'node:crypto';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, sep } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { leerFfmpeg, type Dentro } from '../logica/mirar';
import { AUDIOS, extension, SUBS, VIDEOS } from '../logica/nombres';
import { aTexto } from '../logica/subtitulos';
import { APPS, type AppId, type Video } from '../logica/tipos';
import { Actualizador, LISTA } from './actualizar';
import { apps, pasar } from './apps';
import { Aviso } from './aviso';
import { buscar, enLog, fichar, idDe, origenDe, subsDe } from './biblioteca';
import { clave, contar, correr, flujo, flujoTele, fotograma, oido, pararFlujo, pararFlujoTele, pararTodo, portada } from './ffmpeg';
import { buscarTeles, Tele } from './tele';

const UI = join(__dirname, 'ui');
let ventana: BrowserWindow | null = null;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.commandLine.appendSwitch('disable-component-update');   // Chromium no baja nada por su cuenta
app.setAppUserModelId('app.atomicplayer');
if (process.env.ATOMIC_PLAYER_DATOS) app.setPath('userData', process.env.ATOMIC_PLAYER_DATOS);
if (process.env.ATOMIC_PLAYER_CASA) for (const [k, d] of [['downloads', 'Descargas'], ['videos', 'Videos'], ['music', 'Musica'], ['appData', 'Datos']] as const) app.setPath(k, join(process.env.ATOMIC_PLAYER_CASA, d));

const TODOS = [...VIDEOS, ...AUDIOS];
// Doble clic en un vídeo con la app ya abierta: el archivo se le pasa a la que hay
const esArchivo = (r: string) => { try { return isAbsolute(r) && TODOS.includes(extension(r)) && statSync(r).isFile(); } catch { return false; } };
const llegados = process.argv.slice(1).filter(esArchivo);
if (!app.requestSingleInstanceLock({ llegados })) app.exit();
let avisar: NodeJS.Timeout | undefined;
app.on('second-instance', (_e, _args, _dir, d) => {
  llegados.push(...(d as { llegados?: string[] } | null)?.llegados ?? []);
  clearTimeout(avisar);
  avisar = setTimeout(() => ventana?.webContents.send('llegan'), 200);
  if (ventana?.isMinimized()) ventana.restore();
  ventana?.focus();
});

// ---- ajustes ----
interface Ajustes { carpetas?: string[]; send?: string }
const enDatos = (...p: string[]) => join(app.getPath('userData'), ...p);
const ajustes = (): Ajustes => { try { return JSON.parse(readFileSync(enDatos('ajustes.json'), 'utf8')) ?? {}; } catch { return {}; } };
const apuntar = (a: Ajustes) => writeFileSync(enDatos('ajustes.json'), JSON.stringify({ ...ajustes(), ...a }));
const mias = () => ajustes().carpetas ?? [];

// ---- versiones nuevas. Solo en la instalada: desde el código se actualiza con git pull ----
const registro = (x: string) => {
  const f = enDatos('registro.txt');
  try { if (existsSync(f) && statSync(f).size > 200_000) writeFileSync(f, ''); appendFileSync(f, `${new Date().toISOString()} ${x}\n`); } catch { /* sin registro se vive */ }
};
const actualizador = new Actualizador({ version: app.getVersion(), lista: process.env.ATOMIC_PLAYER_VERSIONES || LISTA, carpeta: app.getPath('userData'),
  pedir: (u, o) => net.fetch(u, { ...o, credentials: 'omit' }), apuntar: registro, alHaber: n => ventana?.webContents.send('novedad', n) });
let apagando = false;

// ---- los vídeos: la interfaz solo maneja números; las rutas no salen de aquí ----
const rutas = new Map<string, string>(), subs = new Map<string, string>(), dentro = new Map<string, { firma: string; x: Dentro }>();
const ruta = (id: string) => { const r = rutas.get(id); if (!r) throw new Aviso('Ese vídeo ya no está.'); return r; };
async function firma(id: string) { const s = await stat(ruta(id)); return `${id}-${s.size}-${Math.round(s.mtimeMs)}`; }
async function mirar(id: string): Promise<Dentro> {
  const f = await firma(id), ya = dentro.get(id);
  if (ya?.firma === f) return ya.x;
  const x = leerFfmpeg(await contar(ruta(id)));
  const audio = AUDIOS.includes(extension(ruta(id)));
  if (audio && !x.audios.length) throw new Aviso('No encuentro sonido en este archivo. Puede que esté dañado o a medio bajar.');
  if (!x.video && !audio) throw new Aviso('No encuentro imagen en este archivo. Puede que esté dañado o a medio bajar.');
  dentro.set(id, { firma: f, x });
  return x;
}
async function meter(r: string): Promise<Video> {
  const v = await fichar(r, origenDe(r, mias()));
  rutas.set(v.id, r);
  return v;
}
const buenos = async (l: string[]) => (await Promise.allSettled(l.map(meter))).flatMap(x => x.status === 'fulfilled' ? [x.value] : []);

/** Las fotos de la biblioteca, de dos en dos y guardadas para la próxima */
const fotos = new Map<string, Promise<number>>();
let haciendo = 0;
const turnos: (() => void)[] = [];
/** De qué segundo es la foto de un vídeo */
const elMomento = (dur: number) => Math.min(dur * .15, 300);
async function foto(id: string): Promise<number> {
  const f = await firma(id), jpg = enDatos('fotos', f + '.jpg'), dato = enDatos('fotos', f + '.txt');
  if (existsSync(dato)) return Number(await readFile(dato, 'utf8')) || 0;
  while (haciendo >= 2) await new Promise<void>(r => turnos.push(r));
  haciendo++;
  try {
    const { dur, video, caratula } = await mirar(id);
    // un videoclip bajado suele traer la suya, que dice más que un momento cualquiera
    if (video && caratula >= 0) {
      await correr(['-v', 'error', '-y', '-i', ruta(id), '-map', `0:v:${caratula}`, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', jpg], 20_000);
      if (existsSync(jpg)) { await writeFile(dato, String(dur)); return dur; }
    }
    if (!video) {   // un audio: su carátula o, si no tiene, el dibujo de su sonido
      await correr(['-v', 'error', '-y', '-i', ruta(id), '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', jpg], 20_000);
      if (!existsSync(jpg)) await correr(['-v', 'error', '-y', '-t', '600', '-i', ruta(id), '-filter_complex', '[0:a:0]aformat=channel_layouts=mono,showwavespic=s=480x270:colors=white:scale=sqrt[v]', '-map', '[v]', '-frames:v', '1', '-q:v', '5', jpg], 20_000);
      await writeFile(dato, String(dur));
      return dur;
    }
    // «-ss» antes que «-i»: salta sin leer el vídeo entero
    await correr(['-v', 'error', '-y', '-ss', String(elMomento(dur)), '-i', ruta(id), '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', jpg], 20_000);
    await writeFile(dato, String(dur));
    return dur;
  } finally { haciendo--; turnos.shift()?.(); }
}

const acciones: Record<string, (...d: any[]) => unknown> = {
  async biblioteca() { return { videos: await buscar(mias(), rutas), carpetas: mias(), permiso: true }; },
  abiertos: () => buenos(llegados.splice(0)),
  novedad: () => actualizador.hay,
  async actualizar() {
    try { await actualizador.instalarYa(); } catch { throw new Aviso('No he podido poner la versión nueva. Prueba más tarde.'); }
    app.quit();
  },
  async elegir() {
    const r = await dialog.showOpenDialog(ventana!, { title: 'Abrir', filters: [{ name: 'Vídeos y audios', extensions: TODOS }, { name: 'Todo', extensions: ['*'] }], properties: ['openFile', 'multiSelections'] });
    return buenos(r.filePaths);
  },
  async registrar(r: string) {
    if (SUBS.includes(extension(r))) { const id = 'fuera:' + idDe(r); subs.set(id, r); return { sub: { id, idioma: '', nombre: r.split(/[\\/]/).pop()! } }; }
    if (!(await stat(r)).isFile()) throw new Aviso('Eso es una carpeta. Añádela abajo, en Carpetas.');
    if (!TODOS.includes(extension(r))) throw new Aviso('Eso no es un vídeo ni un audio que conozca.');
    return { video: await meter(r) };
  },
  async miniatura(id: string) { let p = fotos.get(id); if (!p) { p = foto(id).finally(() => fotos.delete(id)); fotos.set(id, p); } return p; },
  async mirar(id: string) {
    const x = await mirar(id), fuera = await subsDe(ruta(id));
    for (const s of fuera) subs.set(s.id, s.ruta);
    return { dur: x.dur, audios: x.audios, directo: x.directo, subs: [...fuera.map(({ ruta: _, ...s }) => s), ...x.subs] };
  },
  /** Solo los de al lado: se pregunta cada poco por si Atomic Sub acaba de dejar uno */
  async subsNuevos(id: string) { const l = await subsDe(ruta(id)); for (const s of l) subs.set(s.id, s.ruta); return l.map(({ ruta: _, ...s }) => s); },
  async sub(id: string, cual: string) {
    if (cual.startsWith('fuera:')) {
      const r = subs.get(cual);
      if (!r) throw new Aviso('Esos subtítulos ya no están.');
      if ((await stat(r)).size > 20e6) throw new Aviso('Ese archivo es demasiado grande para ser unos subtítulos.');
      return aTexto(await readFile(r));
    }
    const n = Number(/^dentro:(\d+)$/.exec(cual)?.[1] ?? NaN);
    if (Number.isNaN(n)) throw new Aviso('No permitido');
    const f = enDatos('subs', `${await firma(id)}-${n}.srt`);
    if (!existsSync(f)) {
      const { codigo } = await correr(['-v', 'error', '-y', '-i', ruta(id), '-map', `0:s:${n}`, '-f', 'srt', f + '.parte'], 600_000);
      if (codigo !== 0) { await rm(f + '.parte', { force: true }); throw new Aviso('No puedo leer esos subtítulos.'); }
      await rename(f + '.parte', f);
    }
    return aTexto(await readFile(f));
  },
  async cargarSub() {
    const r = await dialog.showOpenDialog(ventana!, { title: 'Subtítulos', filters: [{ name: 'Subtítulos', extensions: SUBS }], properties: ['openFile'] });
    return r.canceled ? null : ((await acciones.registrar(r.filePaths[0])) as { sub: unknown }).sub;
  },
  async anadirCarpeta() {
    const r = await dialog.showOpenDialog(ventana!, { title: 'Una carpeta con vídeos o música', properties: ['openDirectory'] });
    if (!r.canceled) apuntar({ carpetas: [...new Set([...mias(), r.filePaths[0]])] });
    return !r.canceled;
  },
  quitarCarpeta: (c: string) => apuntar({ carpetas: mias().filter(x => x !== c) }),
  ensenar: (id: string) => shell.showItemInFolder(ruta(id)),
  apps: () => apps(ajustes().send),
  pasar: (a: AppId, id: string | null, texto: string) => {
    if (!APPS.includes(a)) throw new Aviso('No permitido');
    return pasar(a, id && ruta(id), String(texto ?? '').slice(0, 2000), ajustes().send, r => apuntar({ send: r }));
  },
  enLog,
  parar: () => pararFlujo(),
  teles: () => buscarTeles(),
  teleConectar: (id: string) => tele.conectar(id),
  teleMandar: (ns: string, para: string, texto: string) => tele.mandar(ns, para, texto),
  teleAlCerrar: (ns: string, para: string, texto: string) => tele.alCerrar(ns, para, texto),
  /** «como»: 0 tal cual si la tele puede, 1 cambiándole la caja y el sonido, 2 entero */
  async telePreparar(id: string, t: number, audio: number, como: number) {
    const x = await mirar(id), r = randomBytes(4).toString('hex');   // cada vez otra dirección: que la tele no tire de lo que recuerda
    await foto(id).catch(() => 0);
    t = Math.max(0, t);
    const directo = !!x.tele && !audio && !como, k = !directo && x.copia && como < 2 ? await clave(ruta(id), t) : -1;
    // copiando la imagen solo se puede empezar en algunos sitios. Si el de antes queda lejos, mejor rehacerla y empezar justo ahí
    const copia = k >= 0 && t - k < 12, de = directo ? 0 : copia ? k : t;
    enTele = { id, vtt: '' };
    return { directo, de, tipo: directo ? x.tele : x.video ? 'video/mp4' : 'audio/mp4', url: tele.url(directo ? `tal/${r}` : `flujo/${r}?t=${de}&a=${Math.trunc(audio)}&c=${copia ? 1 : 0}`), subs: tele.url('subs/' + r), foto: tele.url('foto/' + r) };
  },
  teleSubs: (vtt: string) => { enTele.vtt = String(vtt); },
  teleSoltar: () => { pararFlujoTele(); tele.soltar(); },
  modo: (m: Modo) => ponerModo(m),
};
ipcMain.handle('pedir', async (ev, que: string, ...datos: unknown[]) => {
  if (ev.sender !== ventana?.webContents || !Object.hasOwn(acciones, que)) return { error: 'No permitido' };
  try { return { datos: await acciones[que](...datos) }; } catch (e) {
    if (e instanceof Aviso) return { error: e.message };
    console.error(que, e);
    const c = (e as NodeJS.ErrnoException).code;
    return { error: c === 'ENOENT' ? 'El vídeo ya no está donde estaba.' : c === 'ENOSPC' ? 'No queda sitio en el disco.' : 'Algo ha fallado.' };
  }
});

// Por dónde vas y tus gustos. En un archivo y al momento: así no se pierde aunque cierres justo después
const MEMORIA = ['recuerdos', 'gustos', 'novedades', 'intros', 'listas', 'fuerzas'];
ipcMain.on('memoria', (ev, k: string, texto?: string) => {
  let r: string | null = null;
  if (ev.sender === ventana?.webContents && MEMORIA.includes(k)) try {
    const f = enDatos(k + '.json');
    if (texto === undefined) r = existsSync(f) ? readFileSync(f, 'utf8') : null;
    else { writeFileSync(f + '.tmp', texto); renameSync(f + '.tmp', f); }   // primero aparte: si se va la luz a medias, el bueno sigue entero
  } catch (e) { console.error('memoria', e); }
  ev.returnValue = r;   // una sola vez: la primera ya manda la respuesta
});

// ---- la ventana: normal, pantalla completa o mini, encima de todo en una esquina ----
type Modo = 'normal' | 'completa' | 'mini';
// ---- la tele: solo puede coger el vídeo que se le ha mandado ----
let enTele = { id: '', vtt: '' };
const tele = new Tele(m => ventana?.webContents.send('tele', m), async (que, u, pet, r) => {
  const { id, vtt } = enTele, cual = que.split('/')[0];
  if (cual === 'subs') { r.setHeader('Content-Type', 'text/vtt; charset=utf-8'); r.end(vtt); return; }
  const f = cual === 'foto' ? enDatos('fotos', await firma(id) + '.jpg') : ruta(id);
  let s: Readable;
  if (cual === 'flujo') {
    const x = await mirar(id);
    r.writeHead(200, { 'Content-Type': x.video ? 'video/mp4' : 'audio/mp4', 'Cache-Control': 'no-store' });
    if (pet.method === 'HEAD') { r.end(); return; }
    s = flujoTele(f, Number(u.searchParams.get('t')) || 0, Number(u.searchParams.get('a')) || 0, u.searchParams.get('c') === '1', x.video);
  } else {
    const c = rango(f, pet.headers.range ?? null);
    r.writeHead(c.status, { ...c.headers, 'Content-Type': cual === 'foto' ? 'image/jpeg' : (await mirar(id)).tele });
    if (pet.method === 'HEAD' || c.status === 416) { r.end(); return; }
    s = createReadStream(f, { start: c.de, end: c.a });
  }
  r.on('close', () => s.destroy());
  s.on('error', () => r.destroy());
  s.pipe(r);
});
let antes: Rectangle | null = null;
const MINIMO: [number, number] = [420, 560];
function ponerModo(m: Modo) {
  const v = ventana!;
  if (m !== 'mini' && antes) {
    v.setAlwaysOnTop(false);
    v.setMinimumSize(...MINIMO);
    v.setBounds(antes);
    antes = null;
  }
  if (v.isFullScreen() !== (m === 'completa')) v.setFullScreen(m === 'completa');
  if (m !== 'mini' || antes) return;
  if (v.isMaximized()) v.unmaximize();
  antes = v.getBounds();
  const { x, y, width, height } = screen.getDisplayMatching(antes).workArea, a = 480, h = 302;
  v.setMinimumSize(320, 212);
  v.setBounds({ x: x + width - a - 20, y: y + height - h - 20, width: a, height: h });
  v.setAlwaysOnTop(true, 'floating');
}

const TIPOS: Record<string, string> = { webm: 'video/webm', mkv: 'video/webm', mka: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg' };
/** Un trozo del archivo: así el vídeo se puede mover sin leerlo entero */
function rango(f: string, pide: string | null): { status: number; de: number; a: number; headers: Record<string, string> } {
  const tam = statSync(f).size, m = /^bytes=(\d*)-(\d*)$/.exec(pide ?? '');
  let de = 0, a = tam - 1;
  if (m && (m[1] || m[2])) { if (m[1]) { de = Number(m[1]); if (m[2]) a = Math.min(a, Number(m[2])); } else de = Math.max(0, tam - Number(m[2])); }
  if (de > a) return { status: 416, de, a, headers: { 'Content-Range': `bytes */${tam}` } };
  return { status: m ? 206 : 200, de, a,
    headers: { 'Content-Type': TIPOS[extension(f)] ?? 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(a - de + 1), ...(m && { 'Content-Range': `bytes ${de}-${a}/${tam}` }) } };
}
function trozo(f: string, pide: string | null): Response {
  const { status, headers, de, a } = rango(f, pide);
  return new Response(status === 416 ? null : Readable.toWeb(createReadStream(f, { start: de, end: a })) as ReadableStream, { status, headers });
}

void app.whenReady().then(() => {
  session.defaultSession.setSpellCheckerEnabled(false);   // si no, baja diccionarios de Google
  for (const d of ['fotos', 'subs']) mkdirSync(enDatos(d), { recursive: true });
  protocol.handle('app', async pet => {
    const u = new URL(pet.url), p = decodeURIComponent(u.pathname), [, que, id] = /^\/(foto|portada|fotograma|video|flujo|oido)\/([0-9a-f]{16})$/.exec(p) ?? [];
    try {
      if (que === 'video') return trozo(ruta(id), pet.headers.get('range'));
      if (que === 'foto') { const f = enDatos('fotos', await firma(id) + '.jpg'); return existsSync(f) ? net.fetch(pathToFileURL(f).href) : new Response(null, { status: 404 }); }
      if (que === 'portada') { const { video, dur, caratula } = await mirar(id); return new Response(new Uint8Array(await portada(ruta(id), Math.max(0, caratula), video && caratula < 0 ? elMomento(dur) : 0)), { headers: { 'Content-Type': 'image/jpeg' } }); }
      if (que === 'fotograma') return new Response(new Uint8Array(await fotograma(ruta(id), Math.max(0, Number(u.searchParams.get('t')) || 0))), { headers: { 'Content-Type': 'image/jpeg' } });
      if (que === 'oido') {
        const n = (k: string, tope: number) => Math.max(0, Math.min(tope, Number(u.searchParams.get(k)) || 0));
        return new Response(oido(ruta(id), n('t', 1e6), n('d', 1800), Math.trunc(n('a', 99))), { headers: { 'Content-Type': 'application/octet-stream' } });
      }
      if (que === 'flujo') {
        const x = await mirar(id), t = Number(u.searchParams.get('t')) || 0, a = Number(u.searchParams.get('a')) || 0;
        return new Response(flujo(ruta(id), Math.max(0, t), Math.trunc(a), x.copia && u.searchParams.get('c') !== '0', x.video), { headers: { 'Content-Type': 'video/mp4' } });
      }
    } catch { return new Response(null, { status: 404 }); }
    const f = join(UI, p);
    return f.startsWith(UI + sep) && existsSync(f) ? net.fetch(pathToFileURL(f).href) : new Response(null, { status: 404 });
  });

  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }]) : null);
  ventana = new BrowserWindow({ width: 1240, height: 860, minWidth: MINIMO[0], minHeight: MINIMO[1], backgroundColor: '#000000', title: 'Atomic Player',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#ededed', height: 32 },
    icon: join(UI, 'icono.png'), webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, autoplayPolicy: 'no-user-gesture-required' } });
  ventana.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://github.com/bc-builds/')) void shell.openExternal(url); return { action: 'deny' }; });
  ventana.webContents.on('will-navigate', e => e.preventDefault());
  // si se sale por otro lado (Esc, el sistema), la interfaz se entera
  ventana.on('leave-full-screen', () => ventana?.webContents.send('modo', antes ? 'mini' : 'normal'));
  ventana.on('enter-full-screen', () => ventana?.webContents.send('modo', 'completa'));
  void ventana.loadURL('app://ui/index.html');
  ventana.on('closed', () => { ventana = null; app.quit(); });
  for (const q of ['query-session-end', 'session-end'] as const) ventana.on(q as 'session-end', () => { apagando = true; });
  if (app.isPackaged && process.platform === 'win32') actualizador.empezar();
});
app.on('quit', () => { tele.soltar(); pararTodo(); actualizador.parar(); actualizador.instalarSola(apagando); });

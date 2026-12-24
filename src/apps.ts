import { app, clipboard, dialog, shell } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APPS, type AppAtomic, type AppId } from '../logica/tipos';
import { Aviso } from './aviso';

const NOMBRE: Record<AppId, string> = { download: 'Atomic Download', sub: 'Atomic Sub', convert: 'Atomic Convert', send: 'Atomic Send', elo: 'Atomic Elo', log: 'Atomic Log', french: 'Atomic French' };
const pruebas = process.env.ATOMIC_PLAYER_APPS;   // test/recorrido.test.mjs: una carpeta con apps de mentira

/** Los instaladores de las demás apps dejan su acceso en el menú Inicio: así se sabe si están y cómo se abren */
function acceso(id: AppId): string | null {
  if (pruebas) { const f = join(pruebas, id); return existsSync(f) ? f : null; }
  if (process.platform !== 'win32') return null;
  const menus = [app.getPath('appData'), process.env.ProgramData].filter(Boolean).map(b => join(b!, 'Microsoft', 'Windows', 'Start Menu', 'Programs', NOMBRE[id] + '.lnk'));
  return menus.find(existsSync) ?? null;
}
/** Atomic Send no se instala: es un .exe suelto. Se busca donde se suele quedar, el más nuevo */
function send(puesto?: string): string | null {
  if (pruebas) return acceso('send');
  if (puesto && existsSync(puesto)) return puesto;
  const hay: string[] = [];
  for (const d of [app.getPath('downloads'), app.getPath('desktop')]) try { hay.push(...readdirSync(d).filter(n => /^Atomic-Send-.*\.exe$/i.test(n)).map(n => join(d, n))); } catch { /* sin esa carpeta */ }
  return hay.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null;
}
export const apps = (deSend?: string): AppAtomic[] => APPS.map(id => ({ id, esta: !!(id === 'send' ? send(deSend) : acceso(id)) }));

function correr(prog: string, args: string[], cwd?: string) {
  const entorno = { ...process.env };
  delete entorno.ELECTRON_RUN_AS_NODE;
  return new Promise<void>((ok, mal) => {
    const p = spawn(prog, args, { cwd, env: entorno, detached: true, stdio: 'ignore' });
    p.on('error', () => mal(new Aviso('No he podido abrirla. ¿Sigue instalada?')));
    p.on('spawn', () => { p.unref(); ok(); });
  });
}
/** Los argumentos de un acceso directo, quitando las comillas */
export const partir = (s: string) => [...s.matchAll(/"([^"]*)"|(\S+)/g)].map(m => m[1] ?? m[2]);
async function abrir(id: AppId, lnk: string, archivos: string[] = []) {
  if (pruebas) return correr(lnk, archivos);
  if (!archivos.length) { if (await shell.openPath(lnk)) throw new Aviso(`No he podido abrir ${NOMBRE[id]}.`); return; }
  const a = shell.readShortcutLink(lnk);
  await correr(a.target, [...partir(a.args ?? ''), ...archivos], a.cwd || undefined);
}
/** Copia el archivo como lo haría el Explorador, para pegarlo con Ctrl+V */
const copiarArchivo = (ruta: string) => new Promise<void>((ok, mal) => {
  if (pruebas) { clipboard.writeText(ruta); return ok(); }
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:ATOMIC_ARCHIVO'], { env: { ...process.env, ATOMIC_ARCHIVO: ruta }, windowsHide: true, stdio: 'ignore' });
  p.on('error', mal);
  p.on('close', c => c === 0 ? ok() : mal(new Aviso('No he podido copiar el vídeo.')));
});

/** Le pasa a otra app el vídeo o el texto. Devuelve lo que hay que contarle a quien lo usa */
export async function pasar(id: AppId, ruta: string | null, texto: string, deSend: string | undefined, recordarSend: (r: string) => void): Promise<string> {
  let lnk = id === 'send' ? send(deSend) : acceso(id);
  if (id === 'send' && !lnk && !pruebas) {
    const r = await dialog.showOpenDialog({ title: '¿Dónde tienes Atomic Send?', filters: [{ name: 'Atomic Send', extensions: ['exe'] }], properties: ['openFile'] });
    if (r.canceled) return '';
    recordarSend(lnk = r.filePaths[0]);
  }
  if (!lnk) throw new Aviso(`${NOMBRE[id]} no está instalada.`);
  if ((id === 'sub' || id === 'convert') && ruta) {
    await abrir(id, lnk, [ruta]);
    return id === 'sub' ? 'Se lo he pasado a Atomic Sub. Cuando acabe, los subtítulos salen aquí solos.' : 'Se lo he pasado a Atomic Convert.';
  }
  if (id === 'send') {
    if (ruta) await copiarArchivo(ruta);
    await (pruebas ? correr(lnk, []) : shell.openPath(lnk).then(e => { if (e) throw new Aviso('No he podido abrir Atomic Send.'); }));
    return ruta ? 'Vídeo copiado. En Atomic Send, pulsa Ctrl+V.' : '';
  }
  if (texto) clipboard.writeText(texto);
  await abrir(id, lnk);
  return !texto ? '' : id === 'download' ? 'Enlace copiado. Atomic Download lo pega sola al abrirse.' : `Título copiado: ${texto}. Pégalo en el buscador de Atomic Log.`;
}

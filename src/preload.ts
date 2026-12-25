import { contextBridge, ipcRenderer, webUtils } from 'electron';

const pedir = async (que: string, ...datos: unknown[]) => {
  const r = await ipcRenderer.invoke('pedir', que, ...datos);   // los errores vuelven como dato: así llega el mensaje limpio
  if (r.error) throw Error(r.error);
  return r.datos;
};
const QUE = ['biblioteca', 'abiertos', 'novedad', 'actualizar', 'elegir', 'miniatura', 'mirar', 'subsNuevos', 'sub', 'cargarSub', 'anadirCarpeta', 'quitarCarpeta', 'ensenar', 'apps', 'pasar', 'enLog', 'parar', 'modo', 'teles', 'teleConectar', 'teleMandar', 'teleAlCerrar', 'telePreparar', 'teleSubs', 'teleSoltar'];
contextBridge.exposeInMainWorld('ordenador', {
  ...Object.fromEntries(QUE.map(q => [q, (...d: unknown[]) => pedir(q, ...d)])),
  registrar: (f: File) => pedir('registrar', webUtils.getPathForFile(f)),
  leer: (k: string) => ipcRenderer.sendSync('memoria', k),
  guardar: (k: string, x: string) => { ipcRenderer.sendSync('memoria', k, x); },
  alHaberNovedad: (f: (n: unknown) => void) => { ipcRenderer.on('novedad', (_e, n) => f(n)); },
  alLlegar: (f: () => void) => { ipcRenderer.on('llegan', () => f()); },
  alDeLaTele: (f: (m: unknown) => void) => { ipcRenderer.on('tele', (_e, m) => f(m)); },
  alCambiarModo: (f: (m: string) => void) => { ipcRenderer.on('modo', (_e, m) => f(m)); },
});

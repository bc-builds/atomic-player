// Pulsa «Actualizar» en la app instalada (APP) y espera a que se cierre. Lo lanza test/actualizacion.ps1
import { _electron } from 'playwright-core';

const app = await _electron.launch({ executablePath: process.env.APP }), p = await app.firstWindow();
const adios = new Promise(ok => app.process().once('exit', ok));
await p.waitForFunction(() => /^Hay versión nueva: [\d.]+\. Se instala sola al cerrar$/.test(document.querySelector('#novedad p').innerText), null, { timeout: 90000 });
await p.screenshot({ path: 'capturas/aviso.png' });
await p.evaluate(() => document.querySelector('#novedad button').click());
await Promise.race([adios, new Promise((_, mal) => setTimeout(() => mal(Error('No se cierra al pulsar Actualizar')), 60000))]);
process.exit();

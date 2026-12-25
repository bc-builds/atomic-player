// Usa la app ya instalada (APP): pone vídeos de los que Chromium sabe y de los que no, y se los pasa a otras apps. Lo lanza GitHub Actions en Windows
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { _electron } from 'playwright-core';

const APP = process.env.APP;
process.env.FFMPEG = join(dirname(APP), 'resources', 'ffmpeg.exe');   // el que lleva dentro
const { casa } = await import('./casa.mjs'), { chromecast } = await import('./chromecast.mjs');
const c = await casa({ falsas: false }), ps = (x, env = {}) => execFileSync('powershell', ['-NoProfile', '-Command', x], { encoding: 'utf8', env: { ...process.env, ...env } }).trim();
// Atomic Send es un .exe suelto en Descargas; Atomic Convert, un acceso en el menú Inicio. Los de mentira apuntan a cosas que ya trae Windows
const menu = join(c.C, 'Datos', 'Microsoft', 'Windows', 'Start Menu', 'Programs'), llega = join(c.C, 'llega.txt');
mkdirSync(menu, { recursive: true });
copyFileSync(join(process.env.SystemRoot, 'System32', 'where.exe'), join(c.C, 'Descargas', 'Atomic-Send-1.0.0.exe'));
ps(`$l = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $l.TargetPath = $env:NODO; $l.Arguments = '-e "require(''fs'').writeFileSync(process.env.LLEGA, process.argv[1])"'; $l.Save()`, { LNK: join(menu, 'Atomic Convert.lnk'), NODO: process.execPath });

const abrir = async (...args) => {
  const app = await _electron.launch({ executablePath: APP, args, env: { ...c.env, LLEGA: llega, ATOMIC_PLAYER_TELE: `De mentira@127.0.0.1:${tv.puerto}` } }), p = await app.firstWindow();
  p.on('console', m => { if (m.type() === 'error') console.log('consola:', m.text().slice(0, 300)); });
  p.setDefaultTimeout(40000);
  await p.waitForSelector('body[data-listo]');
  return { app, p };
};
const bien = t => console.log('ok:', t), pulsa = (p, s) => p.evaluate(s => document.querySelector(s).click(), s);
const suena = (p, d = 0) => p.waitForFunction(d => { const v = document.querySelector('#video'); return v.readyState >= 3 && !v.paused && !v.seeking && v.videoWidth && v.currentTime > d + .5; }, d);
const boton = (p, t) => p.locator('#menu').getByText(t, { exact: true }).evaluate(e => e.click());

mkdirSync('capturas', { recursive: true });
const tv = await chromecast();
let { app, p } = await abrir();
try {
  assert.equal(await p.title(), 'Atomic Player');
  // las fotos se hacen solo de lo que se ve: hay que bajar
  await p.waitForFunction(() => { const l = [...document.querySelectorAll('#biblioteca .casilla')]; l.find(x => !x.classList.contains('confoto') && !x.innerText.includes('rota'))?.scrollIntoView(); return l.filter(x => x.classList.contains('confoto')).length === 7; }, null, { polling: 500 });
  assert.equal(await p.locator('#biblioteca .casilla').count(), 8);
  await p.locator('#biblioteca .serie .dale').evaluate(e => e.click());
  await p.waitForFunction(() => document.querySelectorAll('#biblioteca .confoto').length === 2, null, { polling: 500 });
  await p.locator('#serie button').first().evaluate(e => e.click());
  bien('la biblioteca, con sus fotos');
  await p.locator('#biblioteca .dale', { hasText: '1 - Primera' }).evaluate(e => e.click());
  for (const t of ['1 - Primera', '2 - Segunda', '10 - Última']) {
    await p.waitForFunction(t => { const v = document.querySelector('#video'); return document.querySelector('#cabeza h2').textContent === t && v.readyState >= 3 && !v.paused && v.currentTime > .5; }, t);
    await p.evaluate(() => { const b = document.querySelector('#barra'); b.value = 19; b.dispatchEvent(new Event('change')); });
  }
  await pulsa(p, '#volver');
  bien('la música, una detrás de otra');
  for (const [t, como] of [['Un vídeo bajado', 'app:/'], ['La Serie / T1 E1', 'blob:'], ['La vieja', 'blob:']]) {
    await p.evaluate(e => { const s = document.querySelector('#serie'); if (e && s.hidden) document.querySelector('.serie .dale').click(); if (!e && !s.hidden) s.querySelector('button').click(); }, /E\d/.test(t));
    await p.locator('#biblioteca .dale', { hasText: t }).evaluate(e => e.click());
    await suena(p);
    assert.equal(await p.evaluate(() => document.querySelector('#video').src.slice(0, 5)), como);
    await p.evaluate(() => { const b = document.querySelector('#barra'); b.value = 22; b.dispatchEvent(new Event('input')); b.dispatchEvent(new Event('change')); });
    await suena(p, 22);
    bien(`${t}: se ve y se mueve`);
    if (t.startsWith('La Serie')) { await p.waitForFunction(() => document.querySelector('#menus [data-menu=audio]:not([hidden])')); await p.evaluate(() => { const b = document.querySelector('#barra'); b.value = 31; b.dispatchEvent(new Event('change')); }); await p.waitForFunction(() => document.querySelector('#letra1').innerText.includes('Ya son treinta')); bien('subtítulos de dentro'); }
    if (!t.startsWith('La vieja')) await pulsa(p, '#volver');
  }

  await pulsa(p, '[data-menu=atomic]');
  await boton(p, 'Convertir con Convert');
  let dentro = '';
  for (let i = 0; i < 40 && !dentro; i++) { await p.waitForTimeout(500); try { dentro = (await import('node:fs')).readFileSync(llega, 'utf8'); } catch { /* aún no */ } }
  assert.equal(dentro, join(c.pelis, 'La vieja (1999).avi'));
  bien('se lo pasa a otra app por su acceso directo');
  await pulsa(p, '[data-menu=atomic]');
  await boton(p, 'Mandar con Send');
  await p.waitForFunction(() => document.querySelector('#dicho').innerText.includes('Vídeo copiado'));
  assert.equal(ps('Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding = [Text.Encoding]::UTF8; [Windows.Forms.Clipboard]::GetFileDropList()'), join(c.pelis, 'La vieja (1999).avi'));
  bien('lo copia como archivo para Atomic Send');

  // la tele: un mpeg4 entero a H.264 y un mkv con AC3, con el ffmpeg de Windows
  const enTv = async (f, que) => { let v; for (let i = 0; i < 160; i++) { v = await tv.mira(); if (f(v)) return v; await p.waitForTimeout(250); } assert.fail(`${que}: ${JSON.stringify(v)} ${tv.errores} ${tv.cargas.map(l => l.media.contentId)}`); };
  await pulsa(p, '#tele');
  await p.waitForFunction(() => [...document.querySelectorAll('#menu button')].some(b => b.textContent === 'De mentira'));
  await boton(p, 'De mentira');
  await enTv(v => v.ancho === 320 && v.listo > 2 && v.parado, 'el avi, en pausa como estaba');
  await pulsa(p, '#dale');
  await enTv(v => v.t > 1, 'el avi');
  await pulsa(p, '#volver');
  await p.evaluate(() => { const s = document.querySelector('#serie'); if (s.hidden) document.querySelector('.serie .dale').click(); });
  await p.locator('#biblioteca .dale', { hasText: 'T1 E1' }).evaluate(e => e.click());
  await enTv(v => v.ancho === 640 && v.t > 1 && !v.parado && v.sonido > 0, 'el mkv');
  await p.evaluate(() => { const b = document.querySelector('#barra'); b.value = 41; b.dispatchEvent(new Event('change')); });
  await enTv(v => tv.cargas.length > 2 && v.t > 1 && v.letra.join().includes('treinta'), 'saltar');
  await pulsa(p, '#tele'); await boton(p, 'Volver a verlo aquí');
  await suena(p, 30);
  for (let i = 0; i < 40 && tv.abierta; i++) await p.waitForTimeout(250);
  assert.equal(tv.abierta, false);
  await tv.cerrar();
  bien('se ve en la tele y vuelve');

  // doble clic en un vídeo con la app ya abierta
  execFileSync(APP, [join(c.pelis, 'La.Serie.S01E02.1080p.mkv')], { env: c.env, timeout: 30000 });
  await p.waitForFunction(() => document.querySelector('#cabeza h2').textContent === 'La Serie / T1 E2');
  await suena(p);
  await p.evaluate(() => { const b = document.querySelector('#barra'); b.value = 25; b.dispatchEvent(new Event('change')); });
  await suena(p, 25);
  bien('recoge otro vídeo estando abierta');
} catch (e) {
  await p.screenshot({ path: 'capturas/fallo.png' }).catch(() => {});
  console.log(await p.evaluate(() => { const v = document.querySelector('#video'); return JSON.stringify({ alto: innerHeight, fotos: [...document.querySelectorAll('#biblioteca .casilla')].map(x => [x.innerText.split('\n')[0], x.classList.contains('confoto')]), dicho: document.querySelector('#dicho').innerText, aviso: document.querySelector('#aviso').innerText, t: v.currentTime, listo: v.readyState, error: v.error?.message, src: v.src }); }).catch(String));
  throw e;
} finally { await app.close(); }

({ app, p } = await abrir(join(c.pelis, 'La.Serie.S01E02.1080p.mkv')));
try { await suena(p, 24); bien('se abre con un archivo y sigue donde ibas'); } finally { await app.close(); }

// el instalador la apunta en «Abrir con»
const clase = ps(`(Get-ChildItem HKCU:\\Software\\Classes -ErrorAction SilentlyContinue | Where-Object { (Get-ItemProperty "$($_.PSPath)\\shell\\open\\command" -ErrorAction SilentlyContinue).'(default)' -like '*Atomic Player.exe*' }).PSChildName -join '|'`);
assert.ok(clase, 'Windows no sabe que abre vídeos');
bien(`Windows sabe que abre vídeos (${clase})`);

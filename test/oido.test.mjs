// La app de verdad escuchando: la intro sola, los subtítulos que se cuadran, y la música con listas, orden y el mismo volumen
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import electron from 'electron';
import { _electron } from 'playwright-core';
import { episodio } from './casa.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..'), C = mkdtempSync(join(tmpdir(), 'oido-')), pelis = join(C, 'Videos', 'Pelis'), disco = join(C, 'Musica', 'Disco');
let app, p;
const foto = n => process.env.FOTOS && p.screenshot({ path: join(process.env.FOTOS, n + '.png') });
const espera = (f, x, ms = 20000) => p.waitForFunction(f, x, { timeout: ms, polling: 50 });
const t = () => p.evaluate(() => document.querySelector('#video').currentTime);
const suena = (desde = 0) => espera(d => { const v = document.querySelector('#video'); return v.readyState >= 3 && !v.paused && !v.seeking && v.currentTime > d + .2; }, desde);
const ir = t => p.evaluate(t => { const b = document.querySelector('#barra'); b.value = t; b.dispatchEvent(new Event('input')); b.dispatchEvent(new Event('change')); }, t);
const pulsar = (s, texto) => p.evaluate(([s, texto]) => { const b = [...document.querySelectorAll(s)].find(b => !texto || b.textContent.includes(texto)); if (!b) throw Error('No hay ' + s + ' ' + texto); (b.querySelector('input') ?? b).click(); }, [s, texto]);
const menu = q => pulsar(`[data-menu=${q}]`), opcion = o => pulsar('#menu label', o), titulo = q => espera(q => document.querySelector('#cabeza h2').textContent === q, q);
const datos = f => JSON.parse(readFileSync(join(C, 'play', f + '.json'), 'utf8'));

before(async () => {
  for (const d of [pelis, disco, join(C, 'Descargas'), join(C, 'Datos'), join(C, 'usuario')]) mkdirSync(d, { recursive: true });
  const hacer = (...x) => promisify(execFile)(process.env.FFMPEG ?? 'ffmpeg', ['-v', 'error', '-y', ...x]), video = d => ['-f', 'lavfi', '-i', `testsrc2=s=320x180:r=12:d=${d}`], h264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
  // hablan cuando dice «habla», y los subtítulos van 4 segundos adelantados
  let s = 7;
  const azar = () => (s = s * 16807 % 2147483647) / 2147483647, habla = [], hms = x => new Date(x * 1000).toISOString().slice(11, 23).replace('.', ',');
  for (let t = 5; t < 172;) { const d = 1 + azar() * 3; habla.push([t, t + d]); t += d + .5 + azar() ** 2 * 9; }
  writeFileSync(join(pelis, 'Hablan.srt'), habla.map(([a, b], i) => `${i + 1}\n${hms(a - 4)} --> ${hms(b - 3.6)}\nFrase ${i}\n`).join('\n'));
  await Promise.all([
    ...[[1, 6], [2, 17]].map(([n, antes]) => hacer(...video(70), ...episodio(n, antes, 70), '-map', '0:v', '-map', '[a]', '-t', '70', ...h264, '-c:a', 'ac3', join(pelis, `Otra.S01E0${n}.mkv`))),
    hacer(...video(180), '-f', 'lavfi', '-i', 'anoisesrc=c=pink:a=0.5:d=180:s=3', '-f', 'lavfi', '-i', 'anoisesrc=c=brown:a=0.1:d=180:s=4', '-filter_complex', `[1]volume='${habla.map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`).join('+')}':eval=frame[h];[h][2]amix=2:normalize=0[a]`, '-map', '0:v', '-map', '[a]', ...h264, '-c:a', 'aac', join(pelis, 'Hablan.mp4')),
    ...[['1 - Fuerte', 440, 6], ['2 - Floja', 660, .6], ['3 - Media', 550, 2]].map(([n, hz, v]) => hacer('-f', 'lavfi', '-i', `sine=${hz}:d=20,volume=${v}`, '-c:a', 'mp3', join(disco, n + '.mp3'))),
  ]);
  app = await _electron.launch({ executablePath: electron, args: [raiz, '--no-sandbox'], env: { ...process.env, HOME: join(C, 'usuario'), ATOMIC_PLAYER_CASA: C, ATOMIC_PLAYER_DATOS: join(C, 'play'), ATOMIC_PLAYER_APPS: join(C, 'apps') } });
  p = await app.firstWindow();
  p.on('pageerror', e => console.log('ERROR', e.stack));
  p.on('console', m => { if (m.type() === 'error') console.log('consola:', m.text()); });
  await p.waitForSelector('body[data-listo]');
}, { timeout: 60000 });
after(() => app?.close());

test('encuentra la intro sola, y en el siguiente la reconoce en otro sitio', async () => {
  await pulsar('#biblioteca .dale', 'Otra'); await pulsar('#biblioteca .dale', 'T1 E1');
  await suena();
  await espera(() => /He encontrado la intro: 0:0[56] a 0:2[01]/.test(document.querySelector('#dicho').textContent));
  await menu('intro'); await foto('intro-sola');
  assert.match(await p.locator('#menu').textContent(), /La he encontrado sola: de 0:0[56] a 0:2[01]/);
  await opcion('Saltarla sola'); await menu('intro');
  await ir(8); await suena(20);
  assert.ok(await t() < 24, 'salta al final de la intro, no más allá');
  await pulsar('#otro'); await titulo('Otra / T1 E2');
  await suena(); await espera(() => { document.querySelector('[data-menu=intro]').click(); return /encontrado sola: de 0:1[67] a 0:3[12]/.test(document.querySelector('#menu').textContent); });
  await ir(16); await suena(31.4); assert.ok(await t() < 36);
  await menu('intro').then(() => p.evaluate(() => { if (document.querySelector('#menu').hidden) document.querySelector('[data-menu=intro]').click(); }));
  await opcion('Nada'); await ir(20); await suena(20); assert.ok(await t() < 25, 'si no la quieres, no salta');
  assert.ok(await p.locator('#saltar').isHidden());
});
test('se para solo al acabar el episodio, o a la hora que digas', async () => {
  await p.evaluate(() => { if (!document.querySelector('#menu').hidden) document.querySelector('[data-menu=intro]').click(); });
  await pulsar('#volver'); await pulsar('#biblioteca .dale', 'T1 E1'); await suena();
  await menu('mas'); await opcion('Al acabar este'); await foto('mas'); await menu('mas');
  assert.equal(await p.locator('[data-menu=mas]').textContent(), 'Más / al acabar');
  await ir(69); await espera(() => document.querySelector('#fin h2').textContent === 'Apagado');
  await p.waitForTimeout(600); assert.equal(await p.locator('#cabeza h2').textContent(), 'Otra / T1 E1');
  await pulsar('#fin button', 'Siguiente'); await titulo('Otra / T1 E2'); await suena();
  await menu('mas'); await opcion('30 min'); await menu('mas');
  assert.equal(await p.locator('[data-menu=mas]').textContent(), 'Más / 30 min');
  await p.evaluate(() => { const ya = Date.now; Date.now = () => ya() + 31 * 60000; });
  await espera(() => document.querySelector('#video').paused);
  assert.equal(await p.locator('[data-menu=mas]').textContent(), 'Más');
  await p.reload(); await p.waitForSelector('body[data-listo]');
});
test('unos subtítulos que van adelantados se cuadran solos', async () => {
  await pulsar('#biblioteca .dale', 'Hablan'); await suena();
  await menu('subs'); if (await p.evaluate(() => !document.querySelectorAll('#menu input[name=sub]')[1].checked)) await opcion('Hablan.srt'); await menu('subs');
  await espera(() => /Subtítulos cuadrados: \+(3,[6-9]|4|4,[0-4]) s/.test(document.querySelector('#dicho').textContent));
  await menu('subs'); await foto('cuadrados');
  await p.evaluate(() => [...document.querySelectorAll('#menu button')].find(b => b.textContent === 'Antes').click());   // y a mano se sigue pudiendo
  assert.match(await p.locator('#menu .dato').textContent(), /\+(3,\d+|4(,\d+)?) s/);
  await pulsar('#menu button', 'Cuadrarlos solos');
  await espera(() => /cuadrados/.test(document.querySelector('#dicho').textContent) && !document.querySelector('#dicho').hidden);
  await pulsar('#volver');
  const r = Object.entries(datos('recuerdos')).find(([k]) => k.startsWith('Hablan'))[1];
  assert.ok(r.cuadrado.startsWith('fuera:') && Math.abs(r.retraso - 4) < .5, JSON.stringify(r));
});
test('todas las canciones al mismo volumen', async () => {
  await pulsar('#biblioteca .dale', '1 - Fuerte'); await suena();
  await espera(() => JSON.parse(window.ordenador.leer('fuerzas') ?? '{}') && Object.keys(JSON.parse(window.ordenador.leer('fuerzas') ?? '{}')).length === 2);   // esta y la siguiente
  const f = datos('fuerzas'), db = n => Object.entries(f).find(([k]) => k.startsWith(n))[1];
  assert.ok(db('1 - ') < -1 && db('2 - ') >= 8, JSON.stringify(f));
  await espera(() => document.querySelector('#video').volume < .9);
  await p.keyboard.press('n'); await titulo('2 - Floja'); await suena();
  await p.keyboard.press('p'); await titulo('1 - Fuerte'); await suena();
});
test('repetir y al azar', async () => {
  await menu('cola'); await foto('cola'); await opcion('Esta');
  await ir(19.5); await espera(() => document.querySelector('#video').currentTime < 5);
  assert.equal(await p.locator('#cabeza h2').textContent(), '1 - Fuerte');
  await opcion('Todas'); await menu('cola');
  await p.keyboard.press('p'); await titulo('3 - Media'); await suena();   // antes de la primera, la última
  await p.keyboard.press('n'); await titulo('1 - Fuerte');
  await menu('cola'); await opcion('Al azar'); await menu('cola');
  const van = new Set(); for (let i = 0; i < 3; i++) { van.add(await p.locator('#cabeza h2').textContent()); const a = [...van].at(-1); await pulsar('#otro'); await espera(a => document.querySelector('#cabeza h2').textContent !== a, a); await suena(); }
  assert.equal(van.size, 3);   // al azar, pero sin repetir hasta que han sonado todas
  await menu('cola'); await opcion('Nada'); await opcion('Seguidas'); await menu('cola');
  await pulsar('#volver');
});
test('una lista: se hace tocando canciones, se cambia y se borra', async () => {
  await pulsar('#origenes label', 'Canciones'); await pulsar('#listas button', 'Nueva lista');
  await pulsar('#biblioteca .dale', '3 - Media'); await pulsar('#biblioteca .dale', '1 - Fuerte');
  await pulsar('#elijo button', 'Guardar'); assert.match(await p.locator('#aviso').textContent(), /Ponle un nombre/);
  await p.locator('#elijo input').fill('Correr'); await p.evaluate(() => document.querySelector('#elijo').scrollIntoView()); await foto('elijo');
  await pulsar('#elijo button', 'Guardar 2');
  assert.deepEqual(await p.locator('#biblioteca .casilla h3').allTextContents(), ['3 - Media', '1 - Fuerte']);
  await foto('lista');
  await pulsar('#lista button', 'Poner'); await titulo('3 - Media'); await suena();
  await ir(19.3); await titulo('1 - Fuerte'); await suena();
  assert.ok(await p.locator('#otro').isHidden());   // es la última
  await menu('cola'); await opcion('Correr'); await menu('cola');   // fuera de la lista
  await pulsar('#volver');
  assert.deepEqual(await p.locator('#biblioteca .casilla h3').allTextContents(), ['3 - Media']);
  await pulsar('#lista button', 'Cambiar'); await pulsar('#elijo button', 'Todas'); await p.locator('#elijo input').fill('Bici'); await pulsar('#elijo button', 'Guardar 3');
  assert.equal(await p.locator('#lista h3').textContent(), 'Bici');
  await p.keyboard.press('Escape');
  assert.match(await p.locator('#listas').textContent(), /Bici \/ 3Nueva lista/);
  await pulsar('#listas button', 'Bici'); await pulsar('#lista button', 'Borrar'); await pulsar('#lista button', '¿Seguro?');
  assert.deepEqual(datos('listas').listas, []);
  assert.equal(await p.locator('#biblioteca .casilla').count(), 3);
});

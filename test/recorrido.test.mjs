// Abre la app de verdad y la usa: biblioteca, reproducir de todo, subtítulos, seguir donde ibas y las otras apps
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { buildSync } from 'esbuild';
import { _electron } from 'playwright-core';
import { casa } from './casa.mjs';

const raiz = join(import.meta.dirname, '..'), FOTOS = process.env.FOTOS;
if (FOTOS) mkdirSync(FOTOS, { recursive: true });
let c, app, p;
const foto = n => FOTOS && p.screenshot({ path: join(FOTOS, n + '.png') });
const abrir = async (...mas) => {
  app = await _electron.launch({ args: [raiz, '--no-sandbox', ...mas], env: c.env });
  app.process().stderr.on('data', d => { if (/ffmpeg:|Error/.test(d) && !/dbus|gpu|vaapi|gl_/i.test(d)) console.log('   main:', String(d).slice(0, 300)); });
  p = await app.firstWindow();
  p.on('console', m => { if (m.type() === 'error') console.log('   consola:', m.text().slice(0, 300)); });
  await p.waitForSelector('body[data-listo]');
};
before(async () => { c = await casa(); await abrir(); });
after(() => app?.close());

const video = () => p.evaluate(() => { const v = document.querySelector('#video'); return { t: v.currentTime, dur: v.duration, ancho: v.videoWidth, parado: v.paused, listo: v.readyState, src: v.src.slice(0, 5) }; });
const espera = (f, x, ms = 15000) => p.waitForFunction(f, x, { timeout: ms, polling: 50 });
const serie = () => p.evaluate(() => { if (document.querySelector('#serie').hidden) document.querySelector('#biblioteca .casilla.serie .dale').click(); });
const ver = async n => { if (/E\d/.test(n)) await serie(); else await fuera(); await p.locator('#biblioteca .dale', { hasText: n }).evaluate(e => e.click()); await suena(); };
const fuera = () => p.evaluate(() => { if (!document.querySelector('#serie').hidden) document.querySelector('#serie button').click(); });
const suena = (desde = 0) => espera(d => { const v = document.querySelector('#video'); return v.readyState >= 3 && !v.paused && !v.seeking && v.currentTime > d + .3; }, desde);
const ir = async t => { await p.evaluate(t => { const b = document.querySelector('#barra'); b.value = t; b.dispatchEvent(new Event('input')); b.dispatchEvent(new Event('change')); }, t); };
const volver = () => p.evaluate(() => document.querySelector('#volver').click());
const menu = q => p.evaluate(q => document.querySelector(`[data-menu=${q}]`).click(), q);
const pulsar = (donde, t) => p.locator(donde).getByText(t, { exact: true }).first().evaluate(e => (e.closest('label')?.querySelector('input') ?? e).click());
const llega = async (id, ms = 5000) => { for (let i = 0; i < ms / 100; i++) { if (existsSync(join(c.apps, id + '.txt'))) return readFileSync(join(c.apps, id + '.txt'), 'utf8').trim(); await new Promise(r => setTimeout(r, 100)); } throw Error('No ha llegado nada a ' + id); };

test('la biblioteca junta lo de todas las apps', async () => {
  const n = await p.locator('#biblioteca .casilla h3').allTextContents();
  assert.deepEqual([...n].slice(-3).sort(), ['1 - Primera', '10 - Última', '2 - Segunda']);   // los audios, detrás de los vídeos
  assert.deepEqual([...n].slice(0, -3).sort(), ['Jinx / victoria / 8-2-10', 'La Serie', 'La vieja', 'Un vídeo bajado #1', 'rota']);
  assert.deepEqual(await p.locator('#origenes span').allTextContents(), ['Todo 9', 'Canciones 3', 'Download 1', 'Elo 1', 'Vídeos 4', 'Música 3']);
  await espera(() => document.querySelectorAll('#biblioteca .confoto').length >= 4);
  assert.match(await p.locator('#biblioteca .serie').textContent(), /La Serie2 episodiosLog: viendo, vas por T1 E1, le pusiste un 8/);
  await foto('inicio');
  await serie();
  assert.deepEqual(await p.locator('#biblioteca .casilla h3').allTextContents(), ['La Serie / T1 E1', 'La Serie / T1 E2']);
  assert.equal(await p.locator('#serie .lleno').textContent(), 'Ver T1 E1');
  await espera(() => document.querySelectorAll('#biblioteca .confoto').length === 2);
  assert.match(await p.locator('#biblioteca .casilla', { hasText: 'T1 E11' }).textContent(), /1:00 .*Log: viendo/);
  await foto('serie');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#biblioteca .casilla').count(), 8);
  await p.locator('#busca').fill('víeja');
  assert.equal(await p.locator('#biblioteca .casilla').count(), 1);
  await p.locator('#busca').fill('');
  await pulsar('#origenes', 'Elo 1');
  assert.equal(await p.locator('#biblioteca .casilla').count(), 1);
  await pulsar('#origenes', 'Canciones 3');
  await espera(() => document.querySelectorAll('#biblioteca .confoto').length === 3);
  await p.evaluate(() => document.querySelector('#biblioteca').scrollIntoView());
  await foto('audios');
  await pulsar('#origenes', 'Todo 9');
});
const oye = (desde = 0) => espera(d => { const v = document.querySelector('#video'); return v.readyState >= 3 && !v.paused && !v.seeking && v.currentTime > d + .3; }, desde);
test('la música: carátula, la siguiente sola y lo que Chromium no entiende', async () => {
  await p.locator('#biblioteca .dale', { hasText: '1 - Primera' }).evaluate(e => e.click());
  await oye();
  assert.equal((await video()).src, 'app:/');
  await espera(() => { const i = document.querySelector('#portada img'); return !i.hidden && i.naturalWidth === 300; });
  assert.equal(await p.locator('#portada p').first().textContent(), '1 - Primera');
  await foto('musica');
  await ir(19); await espera(() => document.querySelector('#cabeza h2').textContent === '2 - Segunda');
  await oye();
  await espera(() => { const i = document.querySelector('#portada img'); return !i.hidden && i.naturalWidth === 480 && i.naturalHeight === 270; });
  await foto('musica-onda');
  await p.keyboard.press('i'); await p.waitForTimeout(500); await foto('musica-mini'); await p.keyboard.press('Escape');
  await ir(8); await oye(8);
  await p.keyboard.press('n');
  await espera(() => document.querySelector('#cabeza h2').textContent === '10 - Última');
  await oye();
  assert.equal((await video()).src, 'blob:');
  await ir(12); await oye(12);
  assert.ok(await p.locator('#otro').isHidden());
  await volver();
  assert.ok(await p.locator('#seguir').isHidden());   // las canciones no se quedan a medias
});
test('un videoclip: carátula o vídeo sin parar, y va con la música', async () => {
  const donde = () => p.evaluate(() => document.querySelector('#video').currentTime);
  // el que no se reconoce solo se marca a mano
  await ver('Un vídeo bajado');
  assert.ok(await p.locator('#clip').isHidden());
  await pulsar('#menus button', 'Más');
  await p.locator('#menu label', { hasText: 'Sí' }).last().click();
  assert.equal(await p.locator('#clip').textContent(), 'Carátula');
  await ir(17); await oye(17);
  const antes = await donde(), fuente = (await video()).src;
  await pulsar('#clip', 'Carátula');
  await espera(() => { const i = document.querySelector('#portada img'); return !document.querySelector('#portada').hidden && !i.hidden && i.naturalWidth === 640; });
  await foto('clip-caratula');
  const caja = await p.locator('#portada img').boundingBox();
  assert.ok(Math.abs(caja.width - caja.height) < 3, JSON.stringify(caja));
  await oye(antes);
  assert.ok(await donde() < antes + 8 && (await video()).src === fuente);   // es el mismo, sin volver a empezar
  await pulsar('#clip', 'Ver videoclip');
  assert.ok(await p.locator('#portada').isHidden());
  await foto('clip-video');
  await pulsar('#clip', 'Carátula');
  await volver();
  assert.ok(await p.locator('#seguir').isHidden());   // como una canción: ni se queda a medias
  assert.match(await p.locator('#origenes').textContent(), /Canciones 4/);
  // se acuerda, y al quitarle la marca vuelve a ser un vídeo
  await p.locator('#biblioteca .dale', { hasText: 'Un vídeo bajado' }).evaluate(e => e.click());
  await oye();
  assert.ok(await p.locator('#portada').isVisible());
  await pulsar('#menus button', 'Más');
  await p.locator('#menu label', { hasText: 'No' }).last().click();
  assert.ok(await p.locator('#portada').isHidden() && await p.locator('#clip').isHidden());
  await volver();
  assert.match(await p.locator('#origenes').textContent(), /Canciones 3/);
});
test('un mp4 normal va directo y se puede mover', async () => {
  await ver('Un vídeo bajado');
  assert.equal((await video()).src, 'app:/');
  await ir(20);
  await suena(20);
  await volver();
  assert.match(await p.locator('#seguir').textContent(), /Un vídeo bajado #1.*Quedan 0:0\d/);
});
test('un mkv con AC3 se convierte al vuelo, con los tiempos bien', async () => {
  await ver('La Serie / T1 E1');
  let v = await video();
  assert.equal(v.src, 'blob:');
  assert.equal(v.ancho, 640);
  assert.equal(await p.locator('#total').textContent(), '1:00');
  await espera(() => document.querySelector('#letra1').textContent === 'Hola, qué tal');   // hablan inglés: español puesto solo
  await ir(33);
  await suena(33);
  await espera(() => /Ya son treinta/.test(document.querySelector('#letra1').textContent));
  await menu('subs');
  await pulsar('#menu fieldset:nth-child(2)', 'Francés');
  await espera(() => document.querySelector('#letra2').textContent === 'Déjà trente');
  await foto('dos-subtitulos');
  await menu('subs');
  await foto('viendo');
});
test('la imagen que sale es la de ese segundo', async () => {
  // testsrc2 lleva el reloj pintado: se compara con el mismo fotograma sacado aparte
  await p.keyboard.press('k');
  await ir(47.02);
  await espera(() => { const v = document.querySelector('#video'); return !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - 47.02) < .1; });
  await p.waitForTimeout(400);
  const { execFileSync } = await import('node:child_process');
  const saca = t => execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', join(c.pelis, 'La.Serie.S01E01.1080p.mkv'), '-frames:v', '1', '-vf', 'scale=160:90', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const real = Buffer.from(await p.evaluate(() => { const k = document.createElement('canvas'); k.width = 160; k.height = 90; const x = k.getContext('2d'); x.drawImage(document.querySelector('#video'), 0, 0, 160, 90); const d = x.getImageData(0, 0, 160, 90).data; return Array.from({ length: 14400 }, (_, i) => Math.round(d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114)); }));
  const dif = b => b.reduce((s, x, i) => s + Math.abs(x - real[i]), 0) / b.length;
  const d = Object.fromEntries([45, 46, 46.5, 47, 47.5, 48, 49].map(t => [t, dif(saca(t))]));
  assert.equal(Object.entries(d).sort((a, b) => a[1] - b[1])[0][0], '47', JSON.stringify(d));
  await p.keyboard.press('k');
});
test('al pasar por la barra sale la imagen de ese momento', async () => {
  await ir(5); await suena(5);
  const r = await p.locator('#barra').boundingBox();
  const pasar = async s => {
    await p.mouse.move(r.x + r.width * (s + .4) / 60, r.y + r.height / 2);
    await espera(s => { const i = document.querySelector('#punta img'); return document.querySelector('#punta span').textContent === '0:' + s && !i.hidden && i.complete && i.naturalWidth === 240; }, s);
    await p.waitForTimeout(400);
    return p.locator('#punta img').getAttribute('src');
  };
  const a = await pasar(20), b = await pasar(50);
  assert.notEqual(a, b);
  await foto('barra');
  assert.equal(await pasar(20), a);   // la que ya tiene no la pide otra vez
  await p.mouse.move(r.x, 5);
  await espera(() => document.querySelector('#punta').hidden);
});
test('la intro se marca una vez y se salta', async () => {
  await ir(10); await suena(10);
  await menu('intro'); await pulsar('#menu', 'Empieza aquí');
  await ir(28); await suena(28);
  await p.locator('#menu button', { hasText: 'Acaba aquí' }).evaluate(e => e.click());
  await foto('intro');
  await menu('intro');
  await ir(13); await suena(13);
  await p.waitForSelector('#saltar:not([hidden])');
  await foto('saltar');
  await p.locator('#saltar').click();
  await suena(28);
  assert.ok((await video()).t < 33);
  assert.ok(await p.locator('#saltar').isHidden());
  await menu('intro'); await pulsar('#menu', 'Saltarla sola'); await menu('intro');
});
test('cambiar de audio sigue en el mismo sitio', async () => {
  await menu('audio');
  const t = (await video()).t;
  await pulsar('#menu', 'Japonés');
  await suena(t);
  assert.ok((await video()).t < t + 6);
  await menu('audio');
});
const letra = () => p.locator('#letra1').textContent();
const actual = () => p.evaluate(() => document.querySelector('.todas [aria-current] span')?.textContent ?? '');
test('la lista de frases: buscar, saltar, repetir y parar', async () => {
  await p.keyboard.press('l');
  await espera(() => document.querySelectorAll('.todas button').length === 2);
  const lados = await p.evaluate(() => [document.querySelector('#video').getBoundingClientRect().right, document.querySelector('#frases').getBoundingClientRect().left]);
  assert.ok(Math.abs(lados[0] - lados[1]) < 1, 'la lista no tapa la imagen: ' + lados);
  await p.locator('.todas button').nth(1).evaluate(e => e.click());
  await suena(30);
  await espera(() => /treinta/.test(document.querySelector('.todas [aria-current]')?.textContent));
  assert.match(await letra(), /Ya son treinta/);
  await foto('frases');
  await p.locator('#frases input').fill('QUE TAL');
  assert.deepEqual(await p.locator('.todas button:not([hidden]) span').allTextContents(), ['Hola, qué tal Bonjour']);
  await p.locator('#frases input').press('l');   // escribiendo, las teclas son letras
  assert.equal(await p.locator('#frases p').textContent(), 'Nadie dice eso.');
  await p.locator('#frases input').fill('');
  await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('a');
  await espera(() => document.querySelector('#video').currentTime < 30.6);   // al principio de esta; otra vez, a la de antes
  await p.keyboard.press('a');
  await suena(); assert.match(await letra(), /Hola/);
  await pulsar('#frases', 'Repetir');
  await espera(() => document.querySelector('#video').currentTime > 4);
  await espera(() => document.querySelector('#video').currentTime < 2);   // acaba en el 5 y vuelve
  assert.equal(await p.locator('[data-hace=repite]').getAttribute('aria-pressed'), 'true');
  await pulsar('#frases', 'Repetir');
  await pulsar('#frases', 'Parar tras cada una');
  await espera(() => document.querySelector('#video').paused);
  const t = (await video()).t; assert.ok(t > 4.8 && t < 5.5, 'para al acabar la frase: ' + t);
  await p.keyboard.press(' '); await suena(5.5);   // y al darle sigue
  await pulsar('#frases', 'Parar tras cada una');
  await p.keyboard.press('r'); await espera(() => document.querySelector('#video').currentTime < 3);
  await p.keyboard.press('Escape');
  assert.ok(await p.locator('#frases').isHidden());
  assert.ok(await p.locator('#cine').isVisible());
  await p.keyboard.press('d'); await suena(30);   // las teclas van aunque esté cerrada
});
test('voces claras y modo noche', async () => {
  await menu('audio'); await pulsar('#menu', 'Modo noche'); await foto('sonido'); await menu('audio');
  await suena((await video()).t);
  assert.equal(await p.evaluate(() => document.querySelector('#video').volume), 1);
  // el filtro de verdad, con tonos: cuánto sale de cada uno
  const js = buildSync({ entryPoints: [join(raiz, 'ui', 'sonido.ts')], bundle: true, format: 'iife', globalName: 'son', write: false }).outputFiles[0].text;
  await p.evaluate(js + ';window.son = son');
  const db = (modo, hz, izq, der) => p.evaluate(async ([modo, hz, izq, der]) => {
    const c = new OfflineAudioContext(2, 96000, 48000), b = c.createBuffer(2, 96000, 48000), s = c.createBufferSource();
    [izq, der].forEach((g, i) => { const d = b.getChannelData(i); for (let k = 0; k < d.length; k++) d[k] = g * Math.sin(2 * Math.PI * hz * k / 48000); });
    s.buffer = b; window.son.filtrar(c, s, c.destination, modo); s.start();
    const d = (await c.startRendering()).getChannelData(0).subarray(48000);
    return 20 * Math.log10(Math.sqrt(d.reduce((a, x) => a + x * x, 0) / d.length));
  }, [modo, hz, izq, der]);
  const centro = await db('voces', 1000, .01, .01), lados = await db('voces', 1000, .01, -.01), grave = await db('voces', 60, .01, .01), claro = await db('voces', 2500, .01, .01);
  assert.ok(centro - lados > 5.5, `${centro} ${lados}`); assert.ok(claro - grave > 8, `${claro} ${grave}`);
  const fuerte = await db('noche', 500, .9, .9), flojo = await db('noche', 500, .02, .02), antes = await db('', 500, .9, .9) - await db('', 500, .02, .02);
  assert.ok(fuerte - flojo < antes - 15, `${antes} -> ${fuerte - flojo}`);
  assert.ok(flojo > await db('', 500, .02, .02) + 6);
  await menu('audio'); await pulsar('#menu', 'Voces claras'); await pulsar('#menu', 'Normal'); await menu('audio');
  await suena((await video()).t);
});
test('al acabar pasa al siguiente episodio', async () => {
  await ir(59);
  await p.waitForSelector('#fin:not([hidden])', { timeout: 15000 });
  assert.match(await p.locator('#fin h2').textContent(), /^Siguiente en \d: La Serie \/ T1 E2$/);
  await foto('fin');
  await pulsar('#fin', 'Ver ya');
  await suena();
  assert.equal(await p.locator('#cabeza h2').textContent(), 'La Serie / T1 E2');
  await suena(28);   // la intro del segundo, sola: empieza en el 10 y va al 28
  await volver();
  assert.match(await p.locator('#biblioteca .casilla', { hasText: 'T1 E1Visto' }).textContent(), /Visto/);
});
test('un avi viejo también, y Atomic Sub lo subtitula mientras lo ves', async () => {
  await ver('La vieja');
  assert.equal((await video()).ancho, 320);
  assert.equal(await p.locator('#letra1').textContent(), '');
  await ir(31); await suena(31);
  await menu('atomic');
  await foto('menu-atomic');
  await pulsar('#menu', 'Subtitular con Sub');
  assert.equal(await llega('sub'), join(c.pelis, 'La vieja (1999).avi'));
  await espera(() => /Ya son treinta/.test(document.querySelector('#letra1').textContent), null, 12000);
  await menu('atomic'); await pulsar('#menu', 'Convertir con Convert');
  assert.equal(await llega('convert'), join(c.pelis, 'La vieja (1999).avi'));
  await menu('atomic'); await pulsar('#menu', 'Mandar con Send');
  await llega('send');
  await menu('atomic'); await pulsar('#menu', 'Apuntar en Log');
  await llega('log');
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'La vieja');
  await volver();
});
test('las partidas de Elo llevan sus momentos', async () => {
  await ver('Jinx');
  assert.equal(await p.locator('#marcas i').count(), 2);
  await menu('atomic');
  assert.deepEqual(await p.locator('.momentos button').allTextContents(), ['0:05  Te pillan sola', '0:12  Nota mía']);
  await pulsar('.momentos', '0:12  Nota mía');
  await espera(() => document.querySelector('#video').currentTime >= 4);
  await volver();
});
test('un enlace va a Atomic Download', async () => {
  await p.locator('#url').fill('mira https://example.com/v?x=1 mola');
  await p.locator('#enlace button').evaluate(e => e.click());
  await llega('download');
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'https://example.com/v?x=1');
});
test('uno roto lo dice y no se cuelga', async () => {
  await fuera();
  await p.locator('#biblioteca .dale', { hasText: 'rota' }).evaluate(e => e.click());
  await p.waitForSelector('#aviso:not([hidden])');
  assert.match(await p.locator('#aviso').textContent(), /No encuentro imagen/);
  assert.ok(await p.locator('#inicio').isVisible());
});
test('mini y pantalla completa', async () => {
  const medidas = () => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return { ancho: w.getBounds().width, encima: w.isAlwaysOnTop() }; });
  const antes = await medidas();
  await ver('T1 E1');
  await p.keyboard.press('i');
  await p.waitForTimeout(500);
  assert.deepEqual(await medidas(), { ancho: 480, encima: true });
  await foto('mini');
  await p.keyboard.press('Escape');
  await p.waitForTimeout(500);
  assert.deepEqual(await medidas(), antes);
  await volver();
});
test('sigue donde ibas aunque cierres, y se abre con un archivo', async () => {
  await app.close();
  await abrir(join(c.pelis, 'La.Serie.S01E02.1080p.mkv'));
  await suena(27);
  const v = await video();
  assert.ok(v.t > 27 && v.t < 45, `va por ${v.t}`);
});
test('el aviso de versión nueva y las novedades', async () => {
  await volver();
  assert.ok(!await p.locator('#nuevo').isVisible());   // recién instalada
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('novedad', { version: '9.9.9', sola: true }));
  await p.waitForSelector('#novedad:not([hidden])');
  assert.equal(await p.locator('#novedad p').textContent(), 'Hay versión nueva: 9.9.9. Se instala sola al cerrar');
  assert.equal(await p.locator('#novedad button').textContent(), 'Actualizar');
  await app.close();
  const f = join(c.C, 'play', 'novedades.json');
  assert.equal(readFileSync(f, 'utf8'), JSON.stringify({ n: Number(/n: (\d+)/.exec(readFileSync(join(raiz, 'ui/novedades.ts'), 'utf8').split('= [')[1])[1]) }));
  writeFileSync(f, '{"n":0.5}');   // como si viniera de una versión anterior
  await abrir();
  await p.waitForSelector('#nuevo:not([hidden])');
  await foto('novedades');
  await p.locator('#nuevo button').click();
  await app.close();
  await abrir();
  assert.ok(!await p.locator('#nuevo').isVisible());   // una sola vez
});

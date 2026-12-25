// La app de verdad mandando a una tele de mentira
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { _electron } from 'playwright-core';
import { casa } from './casa.mjs';
import { chromecast } from './chromecast.mjs';

const raiz = join(import.meta.dirname, '..');
const SALON = 'Salón ñu ' + process.pid;   // que no se cruce con otra prueba a la vez
let c, app, p, tv;
const foto = n => process.env.FOTOS && p.screenshot({ path: join(process.env.FOTOS, n + '.png') });
const espera = (f, x, ms = 20000) => p.waitForFunction(f, x, { timeout: ms, polling: 50 });
const clic = s => p.evaluate(s => document.querySelector(s).click(), s), barra = () => p.evaluate(() => Number(document.querySelector('#barra').value));
const ir = t => p.evaluate(t => { const b = document.querySelector('#barra'); b.value = t; b.dispatchEvent(new Event('input')); b.dispatchEvent(new Event('change')); }, t);
const pulsar = (s, t) => p.evaluate(([s, t]) => { const b = [...document.querySelectorAll(s)].find(b => b.textContent.includes(t)); if (!b) throw Error('No hay ' + t); (b.querySelector('input') ?? b).click(); }, [s, t]);
const enTv = async (f, que, ms = 20000) => { let v; for (const fin = Date.now() + ms; Date.now() < fin;) { v = await tv.mira(); if (f(v)) return v; await new Promise(r => setTimeout(r, 100)); } assert.fail(`${que}: ${JSON.stringify(v)} ${JSON.stringify(tv.errores)} ${tv.ordenes.join()}`); };
const ver = async t => { if (/E\d/.test(t)) await p.evaluate(() => { if (document.querySelector('#serie').hidden) document.querySelector('.serie .dale').click(); }); else await p.evaluate(() => { if (!document.querySelector('#serie').hidden) document.querySelector('#serie button').click(); }); await pulsar('#biblioteca .dale', t); };
before(async () => {
  [c, tv] = await Promise.all([casa(), chromecast({ nombre: SALON, anuncia: true })]);
  app = await _electron.launch({ args: [raiz, '--no-sandbox'], env: c.env });
  app.process().stderr.on('data', d => { if (/ffmpeg:/.test(d)) console.log('   main:', String(d).slice(0, 300)); });
  p = await app.firstWindow();
  p.on('console', m => { if (m.type() === 'error') console.log('   consola:', m.text().slice(0, 300)); });
  p.on('pageerror', e => console.log('ERROR', e.stack));
  await p.waitForSelector('body[data-listo]');
}, { timeout: 60000 });
after(async () => { await app?.close(); await tv?.cerrar(); });

test('la encuentra en la red y sigue en ella por donde ibas', async () => {
  await ver('Un vídeo bajado');
  await espera(() => document.querySelector('#video').currentTime > .5);
  await ir(8); await espera(() => document.querySelector('#video').currentTime > 8.3);
  await clic('#tele');
  await espera(n => [...document.querySelectorAll('#menu button')].some(b => b.textContent === n), SALON);
  await foto('tele-menu');
  await pulsar('#menu button', SALON);
  const v = await enTv(v => v.t > 9 && !v.parado && v.listo > 2, 'en la tele');
  assert.equal(v.ancho, 640);
  assert.match(tv.cargas[0].media.contentId, /\/tal\//);   // este va tal cual
  await espera(() => document.querySelector('#cine').classList.contains('entele') && !document.querySelector('#video').src);
  assert.equal(await p.locator('#portada .donde').textContent(), 'Se ve en ' + SALON);
  const d = Math.abs(await barra() - (await tv.mira()).t);
  assert.ok(d < 1, `la barra va a la par: ${d}`);
  await p.waitForTimeout(600); await foto('tele-viendo');
});
test('los mandos: pausa, saltar, volumen y velocidad', async () => {
  await clic('#dale'); await enTv(v => v.parado, 'pausa');
  await clic('#dale'); await enTv(v => !v.parado, 'sigue');
  await ir(20); await enTv(v => v.t >= 20 && v.t < 23, 'salta');
  assert.equal(tv.cargas.length, 1);   // sin volver a mandarlo
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(400); assert.ok(Math.abs(tv.volumen - .55) < .01);
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('>'); await enTv(v => v.vel === 1.25, 'velocidad');
  await p.keyboard.press('<');
  await tv.p.evaluate(() => document.querySelector('video').pause());   // con el mando de la tele
  await enTv(v => v.parado, 'pausa');
});
test('un mkv con AC3 se le convierte, con los subtítulos en su sitio', async () => {
  await clic('#volver');
  await enTv(v => v.parado, 'al volver se quita');
  await ver('T1 E1');   // sigue conectada
  await enTv(v => v.t > .5 && !v.parado, 'convertido');
  const l = tv.cargas.at(-1);
  assert.match(l.media.contentId, /\/flujo\//);
  await enTv(v => v.letra.join().includes('qué tal'), 'subtítulos');
  await ir(40);
  await enTv(v => v.letra.join().includes('treinta') && !v.parado, 'subtítulos tras saltar');
  const de = Number(new URL(tv.cargas.at(-1).media.contentId).searchParams.get('t')), v = await tv.mira(), b = await barra();
  assert.ok(de <= 40 && de > 28 && Math.abs(de + v.t - b) < 1, `${de} + ${v.t} = ${b}`);
  await ir(29); await enTv(v => !v.letra.length && v.t > 0, 'aún no toca');
  assert.ok(await barra() < 29.5);
  let antes; await espera(() => Number(document.querySelector('#barra').value) >= 29.9);
  await enTv(v => { if (!v.letra.length) antes = v.t; return v.letra.length; }, 'toca');
  const suma = Number(new URL(tv.cargas.at(-1).media.contentId).searchParams.get('t'));
  assert.ok(Math.abs(suma + (antes ?? 30 - suma) - 30) < .6, `sale a los ${suma + antes}`);
});
test('otro audio, y uno que hay que convertir entero', async () => {
  await clic('[data-menu=audio]'); await pulsar('#menu label', 'Japonés'); await clic('[data-menu=audio]');
  await enTv(() => /a=1/.test(tv.cargas.at(-1).media.contentId), 'pide el otro');
  await enTv(v => v.t > .3 && !v.parado, 'sigue sonando');
  await clic('#volver');
  await ver('La vieja');
  await enTv(v => v.ancho === 320 && v.t > .5, 'mpeg4 a H.264');
  assert.match(tv.cargas.at(-1).media.contentId, /c=0/);
});
test('la música: tal cual o convertida, y al acabar la siguiente', async () => {
  await clic('#volver');
  await ver('2 - Segunda');
  await enTv(v => v.t > .3 && !v.parado, 'flac');
  assert.match(tv.cargas.at(-1).media.contentId, /\/tal\//);
  await ir(18.5);
  await espera(() => document.querySelector('#cabeza h2').textContent === '10 - Última');
  await enTv(v => v.t > .3 && !v.parado && /flujo/.test(tv.cargas.at(-1).media.contentId), 'el wma, convertido');
  await foto('tele-musica');
});
test('volver aquí, y si la tele se va', async () => {
  await clic('#volver'); await ver('Un vídeo bajado');
  await enTv(v => v.t > .5 && !v.parado && v.ancho === 640, 'otra vez');
  await ir(10); await enTv(v => v.t > 10.3, 'por el diez');
  await clic('#tele'); await pulsar('#menu button', 'Volver a verlo aquí');
  await espera(() => { const v = document.querySelector('#video'); return v.currentTime > 10.5 && v.currentTime < 16 && !v.paused; });
  for (let i = 0; i < 50 && tv.abierta; i++) await p.waitForTimeout(100);
  assert.equal(tv.abierta, false);   // no deja la tele encendida con lo nuestro
  const conecta = async () => { const van = tv.cargas.length; await clic('#tele'); await espera(n => [...document.querySelectorAll('#menu button')].some(b => b.textContent === n), SALON); await pulsar('#menu button', SALON); await enTv(v => tv.cargas.length > van && v.t > 10 && v.listo > 2, 'conectada'); };
  await conecta(); await tv.cerrarApp();   // alguien pone otra cosa
  await espera(() => /Ya no se ve/.test(document.querySelector('#dicho').textContent) && document.querySelector('#video').currentTime > 10 && document.querySelector('#video').paused);
  await conecta(); tv.cortar();   // se va la wifi
  await espera(() => !document.querySelector('.entele') && document.querySelector('#video').currentTime > 10 && document.querySelector('#video').paused);
  await conecta();
});
test('nadie más de la wifi puede coger nada, y al cerrar la app se apaga', async () => {
  const u = tv.cargas.at(-1).media.contentId, mala = new URL(u);
  assert.equal((await fetch(u, { headers: { Range: 'bytes=0-9' } })).status, 206);
  mala.pathname = mala.pathname.replace(/^\/./, m => '/' + (m[1] === '0' ? '1' : '0'));
  assert.equal((await fetch(mala)).status, 404);
  await app.close(); app = null;
  for (let i = 0; i < 50 && tv.abierta; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(tv.abierta, false);
  await assert.rejects(fetch(u));
  assert.deepEqual(tv.errores.filter(e => e !== 'FINISHED'), []);
});

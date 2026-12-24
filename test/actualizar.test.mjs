// El actualizador contra un GitHub de mentira
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { Actualizador, elegir, esMasNueva } from '../dist/logica/actualizar.mjs';

const EXE = Buffer.from('instalador de mentira'.repeat(50_000)), sha = b => 'sha256:' + createHash('sha256').update(b).digest('hex');
let web, base, sirve;
before(async () => {
  web = createServer((q, r) => { if (q.url === '/lista') r.end(JSON.stringify(sirve)); else if (q.url === '/exe') r.end(EXE); else { r.statusCode = 404; r.end(); } }).listen(0, '127.0.0.1');
  await new Promise(r => web.once('listening', r));
  base = `http://127.0.0.1:${web.address().port}`;
});
after(() => web.close());
const exe = (digest, n = 'Atomic-Player-Instalador-x.exe') => ({ name: n, digest, browser_download_url: base + '/exe' });
function nuevo(carpeta = mkdtempSync(join(tmpdir(), 'play ')), lista = base + '/lista') {
  const dicho = [], lanzado = [], avisos = [];
  return { carpeta, dicho, lanzado, avisos, a: new Actualizador({ version: '0.1.9', lista, carpeta, pedir: fetch, apuntar: x => dicho.push(x), alHaber: n => avisos.push(n), lanzar: (...x) => lanzado.push(x) }) };
}

test('compara por números', () => {
  assert.ok(esMasNueva('1.9.10', '1.9.9'));
  assert.ok(!esMasNueva('1.9.9', '1.9.10'));
  assert.ok(!esMasNueva('1.9', '1.9.0'));
  assert.ok(esMasNueva('2.0', '1.99.99'));
});
test('solo coge las de Windows, publicadas y con huella', () => {
  const v = (tag_name, assets, mas) => ({ tag_name, assets, ...mas }), h = sha(EXE);
  assert.equal(elegir([v('v0.1.30', [{ name: 'Atomic-Player-0.1.30-arm64-v8a.apk', digest: h }]), v('v0.1.10', [exe(h)]), v('v0.1.9', [exe(h)]), v('v0.1.40', [exe(h)], { draft: true }), v('v0.1.41', [exe(h)], { prerelease: true }), v('v0.1.42', [exe(null)])], '0.1.9').version, '0.1.10');
  assert.equal(elegir([v('v0.1.9', [exe(h)])], '0.1.9'), null);
  assert.equal(elegir({ message: 'Not Found' }, '0.1.9'), null);
});
test('la baja, la comprueba y la instala al cerrar, sin reabrir', async () => {
  sirve = [{ tag_name: 'v0.1.10', assets: [exe(sha(EXE))] }];
  const x = nuevo();
  await x.a.preparar();
  assert.deepEqual(x.avisos.at(-1), { version: '0.1.10', sola: true });
  assert.ok(x.a.instalarSola(false));
  const [ruta, args] = x.lanzado[0];
  assert.deepEqual(readFileSync(ruta), EXE);
  assert.deepEqual(args, ['/S', '--updated']);
  assert.ok(!x.a.instalarSola(false));   // una vez por cierre
  assert.match(x.dicho.join('\n'), /tengo 0\.1\.9, hay 0\.1\.10[^]*lista para instalarse[^]*Instalando/);
});
test('si no coincide la huella, la borra y no la instala; a la segunda lo deja', async () => {
  sirve = [{ tag_name: 'v0.1.10', assets: [exe('sha256:' + '0'.repeat(64))] }];
  const x = nuevo();
  for (let i = 0; i < 2; i++) await assert.rejects(x.a.preparar(), /no coincide/);
  assert.deepEqual(readdirSync(join(x.carpeta, 'actualizacion')), []);
  await x.a.preparar();
  assert.deepEqual(x.avisos.at(-1), { version: '0.1.10', sola: false });
  assert.ok(!x.a.instalarSola(false));
  assert.equal(x.lanzado.length, 0);
});
test('no insiste más de dos veces, pero el botón sigue', async () => {
  sirve = [{ tag_name: 'v0.1.10', assets: [exe(sha(EXE))] }];
  const { carpeta } = nuevo(), abrirYCerrar = async () => { const x = nuevo(carpeta); await x.a.preparar(); x.a.instalarSola(false); return x; };
  assert.equal((await abrirYCerrar()).lanzado.length, 1);
  assert.equal((await abrirYCerrar()).lanzado.length, 1);
  const x = await abrirYCerrar();
  assert.equal(x.lanzado.length, 0);
  await x.a.instalarYa();
  assert.deepEqual(x.lanzado[0][1], ['/S', '--updated', '--force-run']);
  sirve[0].tag_name = 'v0.1.11';   // con otra versión se empieza de cero
  assert.equal((await abrirYCerrar()).lanzado.length, 1);
});
test('ni con Windows apagándose, ni si alguien toca el instalador', async () => {
  sirve = [{ tag_name: 'v0.1.10', assets: [exe(sha(EXE))] }];
  const x = nuevo();
  await x.a.preparar();
  assert.ok(!x.a.instalarSola(true));
  assert.equal(x.a.intentos('0.1.10'), 0);
  await x.a.preparar();
  writeFileSync(join(x.carpeta, 'actualizacion', 'Atomic-Player-Instalador-0.1.10.exe'), 'otra cosa');
  assert.ok(!x.a.instalarSola(false));
  assert.equal(x.lanzado.length, 0);
});
test('sin internet lo apunta y vuelve a probar; al día, limpia', async () => {
  const x = nuevo(undefined, 'http://127.0.0.1:1/lista');
  x.a.empezar();
  for (let i = 0; i < 50 && !x.dicho.length; i++) await new Promise(r => setTimeout(r, 50));
  x.a.parar();
  assert.match(x.dicho[0], /No he podido actualizar/);
  assert.equal(x.avisos.length, 0);
  sirve = [{ tag_name: 'v0.1.10', assets: [exe(sha(EXE))] }];
  const y = nuevo();
  await y.a.preparar();
  sirve = [];
  await y.a.preparar();
  assert.ok(!existsSync(join(y.carpeta, 'actualizacion')));
  assert.equal(y.avisos.at(-1), null);
});

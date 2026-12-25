import { build } from 'esbuild';
import { cpSync, rmSync } from 'node:fs';

const comun = { bundle: true, logLevel: 'warning', target: 'es2022', minify: true, legalComments: 'none' };
rmSync('dist', { recursive: true, force: true });
await Promise.all([
  build({ ...comun, platform: 'node', format: 'cjs', external: ['electron'], outdir: 'dist', entryPoints: ['src/main.ts', 'src/preload.ts'] }),
  build({ ...comun, platform: 'browser', format: 'iife', target: 'chrome83', outdir: 'dist/ui', entryPoints: ['ui/app.ts'] }),   // el WebView de un Android 10 sin actualizar
  build({ ...comun, platform: 'node', format: 'esm', outdir: 'dist/logica', entryNames: '[name]', entryPoints: ['logica/nombres.ts', 'logica/subtitulos.ts', 'logica/oido.ts', 'logica/cola.ts', 'logica/tele.ts', 'logica/mirar.ts', 'src/actualizar.ts'], outExtension: { '.js': '.mjs' } }),   // para test/logica.test.mjs
]);
cpSync('ui', 'dist/ui', { recursive: true, filter: f => !/\.(ts|css)$/.test(f) });
await build({ ...comun, bundle: false, target: 'chrome83', outdir: 'dist/ui', entryPoints: ['ui/base.css', 'ui/estilo.css'] });

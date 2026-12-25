// Lo que se saca de escuchar: la intro que comparten dos episodios, cuánto hay que mover unos subtítulos y lo fuerte que suena una canción.
// Todo entra igual: un canal a 8000 muestras por segundo, de -1 a 1. Funciona en trozos y suelta el hilo a menudo para que la pantalla no se pare.
import type { Frase } from './subtitulos';

export const HZ = 8000;
export type Sonido = AsyncIterable<Float32Array>;
let respirado = 0;
const respirar = async () => { if (performance.now() - respirado > 14) { await new Promise(r => setTimeout(r)); respirado = performance.now(); } };

// ---- la huella: 32 bits por cada 64 ms, según qué tonos suben y cuáles bajan. Aguanta otro volumen y otra compresión ----
const VENTANA = 2048, PASO = 512;
export const PULSO = PASO / HZ;
/** 0 = silencio: ahí no hay nada que comparar */
export type Huella = Int32Array;
const COS = new Float64Array(VENTANA / 2), SEN = new Float64Array(VENTANA / 2), HANN = new Float64Array(VENTANA), VUELTO = new Uint16Array(VENTANA);
for (let i = 0; i < VENTANA / 2; i++) { COS[i] = Math.cos(2 * Math.PI * i / VENTANA); SEN[i] = Math.sin(2 * Math.PI * i / VENTANA); }
for (let i = 0; i < VENTANA; i++) { HANN[i] = .5 - .5 * Math.cos(2 * Math.PI * i / VENTANA); for (let k = 0, x = i; k < 11; k++, x >>= 1) VUELTO[i] = VUELTO[i] << 1 | x & 1; }
const BANDAS = Array.from({ length: 34 }, (_, i) => Math.round(300 * (2900 / 300) ** (i / 33) * VENTANA / HZ));
const re = new Float64Array(VENTANA), im = new Float64Array(VENTANA);
function fourier() {
  for (let n = 2; n <= VENTANA; n *= 2) {
    const m = n / 2, s = VENTANA / n;
    for (let i = 0; i < VENTANA; i += n) for (let k = 0, w = 0; k < m; k++, w += s) {
      const a = i + k, b = a + m, x = re[b] * COS[w] + im[b] * SEN[w], y = im[b] * COS[w] - re[b] * SEN[w];
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}
export async function huella(sonido: Sonido): Promise<Huella> {
  const salen: number[] = [], b = new Float32Array(VENTANA), e = new Float64Array(33);
  let n = 0, antes = new Float64Array(32), va = new Float64Array(32), primera = true;
  for await (const trozo of sonido) for (let p = 0; p < trozo.length;) {
    const cabe = Math.min(VENTANA - n, trozo.length - p);
    b.set(trozo.subarray(p, p + cabe), n);
    n += cabe; p += cabe;
    if (n < VENTANA) break;
    let fuerza = 0;
    for (let i = 0; i < VENTANA; i++) { re[VUELTO[i]] = b[i] * HANN[i]; im[i] = 0; fuerza += b[i] * b[i]; }
    fourier();
    for (let k = 0; k < 33; k++) { e[k] = 0; for (let i = BANDAS[k]; i < BANDAS[k + 1]; i++) e[k] += re[i] * re[i] + im[i] * im[i]; }
    let bits = 0;
    for (let k = 0; k < 32; k++) { va[k] = e[k] - e[k + 1]; if (va[k] > antes[k]) bits |= 1 << k; }
    salen.push(primera || fuerza / VENTANA < 1e-6 ? 0 : bits || 1);
    primera = false;
    [antes, va] = [va, antes];
    b.copyWithin(0, PASO);
    n -= PASO;
    await respirar();
  }
  return Int32Array.from(salen);
}
function distintos(a: number, b: number) {
  if (!a || !b) return 16;
  let x = a ^ b;
  x -= x >>> 1 & 0x55555555;
  x = (x & 0x33333333) + (x >>> 2 & 0x33333333);
  return Math.imul(x + (x >>> 4) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
interface Trozo { a: number; b: number; largo: number; puntos: number }
/** El trozo más largo que suena igual en las dos, estén donde estén. «a» y «b» son dónde empieza en cada una */
async function masIgual(x: Huella, y: Huella): Promise<Trozo> {
  let mejor: Trozo = { a: 0, b: 0, largo: 0, puntos: 0 };
  for (let d = 1 - y.length; d < x.length; d++) {   // «d»: cuánto va corrida una de la otra
    let suma = 0, de = Math.max(0, d);
    for (let i = de, hasta = Math.min(x.length, y.length + d); i < hasta; i++) {
      suma += 11.5 - distintos(x[i], y[i - d]);   // dos sonidos cualquiera se diferencian en 16
      if (suma <= 0) { suma = 0; de = i + 1; } else if (suma > mejor.puntos) mejor = { a: de, b: de - d, largo: i + 1 - de, puntos: suma };
    }
    if (!(d & 15)) await respirar();
  }
  return mejor;
}
const MINIMO = 12 / PULSO, MAXIMO = 160 / PULSO;
/** La intro: lo que suena igual en dos episodios. null si no hay nada claro, o si es casi todo (el mismo episodio dos veces) */
export async function comun(x: Huella, y: Huella) {
  const t = await masIgual(x, y);
  return t.largo < MINIMO || t.largo > MAXIMO || t.puntos < t.largo * 2 || t.largo > Math.min(x.length, y.length) * .8 ? null : t;
}
/** Busca en un episodio una intro que ya se conoce */
export async function encontrar(intro: Huella, x: Huella): Promise<{ de: number; a: number } | null> {
  const t = await masIgual(x, intro);
  if (t.largo < intro.length * .6 || t.puntos < t.largo * 2) return null;
  const de = t.a - t.b;
  return { de: Math.max(0, de) * PULSO, a: (de + intro.length) * PULSO };
}
export const aLetras = (h: Huella) => btoa(String.fromCharCode(...new Uint8Array(h.buffer, h.byteOffset, h.byteLength)));
export const deLetras = (s: string): Huella => new Int32Array(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);

// ---- cuadrar subtítulos: cuándo hay voz contra cuándo hay letras ----
export const TICTAC = .1;
/** Los decibelios de cada décima en cinco franjas de la voz: la música suele llenar alguna, pero no todas */
export async function voz(sonido: Sonido): Promise<Float32Array[]> {
  const largo = HZ * TICTAC, filtros = [420, 750, 1250, 2000, 2900].map(f => {   // paso de banda, media octava a cada lado
    const w = 2 * Math.PI * f / HZ, al = Math.sin(w) / 3, a0 = 1 + al;
    return { b: al / a0, a1: -2 * Math.cos(w) / a0, a2: (1 - al) / a0, y1: 0, y2: 0, suma: 0, salen: [] as number[] };
  });
  let n = 0, x1 = 0, x2 = 0;
  for await (const trozo of sonido) for (const x of trozo) {
    for (const f of filtros) { const y = f.b * (x - x2) - f.a1 * f.y1 - f.a2 * f.y2; f.y2 = f.y1; f.y1 = y; f.suma += y * y; }
    x2 = x1; x1 = x;
    if (++n === largo) { for (const f of filtros) { f.salen.push(10 * Math.log10(f.suma / largo + 1e-8)); f.suma = 0; } n = 0; }
  }
  return filtros.map(f => Float32Array.from(f.salen));
}
/** Cada décima contra lo de alrededor: así una escena callada cuenta lo mismo que una ruidosa */
function destacar(v: Float32Array): Float32Array {
  const s = new Float64Array(v.length + 1), c = new Float64Array(v.length + 1), r = new Float32Array(v.length), W = 200;
  for (let i = 0; i < v.length; i++) { s[i + 1] = s[i] + v[i]; c[i + 1] = c[i] + v[i] * v[i]; }
  for (let i = 0; i < v.length; i++) {
    const a = Math.max(0, i - W), b = Math.min(v.length, i + W), m = (s[b] - s[a]) / (b - a), d = Math.sqrt(Math.max(0, (c[b] - c[a]) / (b - a) - m * m));
    r[i] = Math.max(-1.5, Math.min(1.5, (v[i] - m) / Math.max(d, 2)));
  }
  return r;
}
const juntar = (l: Float32Array[]) => l[0].map((_, i) => l.reduce((a, x) => a + x[i], 0) / l.length);
const TOPE = 60;   // hasta un minuto de más o de menos
/** Los de una copia a otra velocidad se van separando poco a poco: cine a 24 (o 23,976) y tele europea a 25 */
const ESCALAS = [1, 25 / 23.976, 23.976 / 25, 25 / 24, 24 / 25, 1.001, 1 / 1.001];
export interface Ajuste { escala: number; retraso: number }
/** «Trozos»: la voz de varios sitios del vídeo y en qué segundo empieza cada uno. null si no está claro: mejor no tocar */
export async function cuadrar(frases: Frase[], trozos: { t: number; v: Float32Array[] }[]): Promise<Ajuste | null> {
  const oido = trozos.map(x => ({ de: Math.round(x.t / TICTAC), z: juntar(x.v.map(destacar)) })), N = TOPE / TICTAC;
  let mejor = { puntos: -1, escala: 1, d: 0, claro: false };
  for (const escala of ESCALAS) {
    const fin = Math.max(...oido.map(o => o.de + o.z.length)) + N + 1, hay = new Uint8Array(fin + N), notas = new Float64Array(2 * N + 1);
    for (const f of frases) hay.fill(1, N + Math.round(f.de * escala / TICTAC), N + Math.round(f.a * escala / TICTAC));
    for (let d = -N; d <= N; d++) {
      let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const { de, z } of oido) for (let i = 0, j = N + de - d; i < z.length; i++, j++) { const x = z[i], y = hay[j] ?? 0; n++; sx += x; sxx += x * x; sy += y; if (y) sxy += x; }
      const v = (sxx - sx * sx / n) * (sy - sy * sy / n);
      notas[d + N] = v > 0 ? (sxy - sx * sy / n) / Math.sqrt(v) : 0;
      if (!(d & 7)) await respirar();
    }
    let k = 0, media = 0, var_ = 0, otro = 0;
    for (let i = 0; i < notas.length; i++) if (notas[i] > notas[k]) k = i;
    for (let i = 0; i < notas.length; i++) { media += notas[i]; if (Math.abs(i - k) > 20) otro = Math.max(otro, notas[i]); }
    media /= notas.length;
    for (const x of notas) var_ += (x - media) ** 2;
    const claro = notas[k] > .15 && notas[k] > otro * 1.35 && notas[k] - media > 4 * Math.sqrt(var_ / notas.length);
    // cambiar la velocidad solo si se nota de verdad
    if (notas[k] > mejor.puntos * (mejor.claro ? 1.08 : 1)) mejor = { puntos: notas[k], escala, d: (k - N) * TICTAC, claro };
  }
  // los subtítulos se quedan un poco cuando la voz ya ha callado, y eso tira de la cuenta un cuarto de segundo
  return mejor.claro ? { escala: mejor.escala, retraso: Math.round((mejor.d + .25) * 10) / 10 } : null;
}

// ---- lo fuerte que suena una canción ----
const META = -18;
/** Los decibelios que hay que subirle o bajarle para que suene como las demás. Lo callado no cuenta */
export async function igualar(sonido: Sonido): Promise<number> {
  const l: number[] = [];
  let n = 0, suma = 0, pico = 0, antes = 0, y = 0;
  for await (const trozo of sonido) for (const x of trozo) {
    y = .95 * (y + x - antes); antes = x;   // los graves se oyen menos de lo que miden
    suma += y * y;
    if (Math.abs(x) > pico) pico = Math.abs(x);
    if (++n === HZ * .4) { l.push(suma / n); n = suma = 0; }
  }
  const media = (l: number[]) => l.reduce((a, x) => a + x, 0) / l.length, oidos = l.filter(x => x > 1e-7);
  if (!oidos.length) return 0;
  const suelo = media(oidos) / 10, sube = META - 10 * Math.log10(media(oidos.filter(x => x > suelo)));
  // subir, solo hasta donde no rompa
  return Math.round(Math.max(-14, Math.min(sube, 9, Math.max(0, -1.5 - 20 * Math.log10(pico)))) * 10) / 10;
}

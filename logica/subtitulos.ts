export interface Frase { de: number; a: number; texto: string }

const seg = (s: string) => { const [h, m, x] = s.replace(',', '.').split(':').length === 3 ? s.replace(',', '.').split(':') : ['0', ...s.replace(',', '.').split(':')]; return Number(h) * 3600 + Number(m) * 60 + Number(x); };
const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', nbsp: ' ', quot: '"', lrm: '', rlm: '' };
/** Fuera negritas, colores y posiciones: aquí todos se ven igual */
const pelar = (s: string) => s.replace(/\{\\[^}]*\}/g, '').replace(/<\/?[a-z][^>]*>/gi, '').replace(/<\d[\d:.]*>/g, '').replace(/&(\w+);/g, (x, n) => ENTIDADES[n] ?? x).trim();

/** Lee srt, vtt o ass. No hace falta decirle cuál es */
export function leerSubs(crudo: string): Frase[] {
  const t = crudo.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), salen: Frase[] = [];
  if (/^\[Script Info\]/im.test(t) || /^Dialogue:/m.test(t)) {
    const campos = /^\[Events\][^]*?^Format:(.*)$/im.exec(t)?.[1].split(',').map(x => x.trim().toLowerCase()) ?? ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
    const de = campos.indexOf('start'), a = campos.indexOf('end');
    for (const m of t.matchAll(/^Dialogue:(.*)$/gm)) {
      const p = m[1].split(','), texto = p.slice(campos.length - 1).join(',');
      if (/\{[^}]*\\p[1-9]/.test(texto)) continue;   // dibujos, no letras
      salen.push({ de: seg(p[de].trim()), a: seg(p[a].trim()), texto: pelar(texto.replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' ')) });
    }
  } else {
    const T = String.raw`((?:\d+:)?\d{1,2}:\d{1,2}[.,]\d{1,3})`, tiempo = new RegExp(`^\\s*${T}\\s*-->\\s*${T}`);
    const lineas = t.split('\n');
    for (let i = 0; i < lineas.length; i++) {
      const m = tiempo.exec(lineas[i]);
      if (!m) continue;
      const texto: string[] = [];
      while (i + 1 < lineas.length && lineas[i + 1].trim() && !tiempo.test(lineas[i + 1])) texto.push(lineas[++i]);
      if (i + 1 < lineas.length && tiempo.test(lineas[i + 1])) texto.pop();   // sin línea en blanco entre medias, la última era el número
      salen.push({ de: seg(m[1]), a: seg(m[2]), texto: pelar(texto.join('\n')) });
    }
  }
  return salen.filter(f => f.texto && f.a > f.de).sort((x, y) => x.de - y.de);
}
/** La última que ha empezado en ese segundo. -1 si aún ninguna */
export function ultima(frases: Frase[], t: number): number {
  let i = 0, j = frases.length;
  while (i < j) { const k = (i + j) >> 1; if (frases[k].de <= t) i = k + 1; else j = k; }
  return i - 1;
}
/** Lo que toca en ese segundo. Puede haber dos frases a la vez */
export function enEl(frases: Frase[], t: number): string {
  const i = ultima(frases, t), van: string[] = [];
  for (let k = i; k >= 0 && k > i - 11; k--) if (frases[k].a > t && !van.includes(frases[k].texto)) van.unshift(frases[k].texto);
  return van.join('\n');
}
/** Los subtítulos viejos vienen en cualquier codificación */
export function aTexto(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

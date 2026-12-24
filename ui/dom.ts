export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export function crear<K extends keyof HTMLElementTagNameMap>(que: K, clase = '', texto = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(que);
  if (clase) e.className = clase;
  if (texto) e.textContent = texto;
  return e;
}
export const boton = (texto: string, alPulsar: () => void) => { const b = crear('button', 'accion', texto); b.type = 'button'; b.onclick = alPulsar; return b; };
/** Elegir una de varias */
export function opciones(titulo: string, nombre: string, lista: [string, string][], puesta: string, alElegir: (v: string) => void) {
  const f = crear('fieldset'), o = crear('div', 'opciones');
  for (const [v, t] of lista) {
    const l = crear('label'), r = crear('input');
    Object.assign(r, { type: 'radio', name: nombre, value: v, checked: v === puesta });
    r.onchange = () => alElegir(v);
    l.append(r, crear('span', '', t));
    o.append(l);
  }
  f.append(crear('legend', '', titulo), o);
  return f;
}
export function avisar(...textos: string[]) {
  $('aviso').replaceChildren(...textos.map(t => { const p = crear('p'); p.append(crear('span', '', t)); return p; }));
  $('aviso').hidden = !textos.length;
}

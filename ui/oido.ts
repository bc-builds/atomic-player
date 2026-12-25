/** El sonido de un trozo del archivo, sin tener que reproducirlo. Llega según se va leyendo */
export async function* escuchar(id: string, de: number, dura: number, audio: number, corta: AbortSignal): AsyncGenerator<Float32Array> {
  const r = await fetch(`/oido/${id}?t=${de.toFixed(2)}&d=${dura.toFixed(2)}&a=${audio}`, { signal: corta });
  if (!r.ok) throw Error('No puedo escuchar este archivo.');
  const lector = r.body!.getReader();
  let suelto = -1, hay = false;   // un trozo puede acabar en media muestra
  for (;;) {
    const { value, done } = await lector.read();
    if (done) break;
    const b = value!, x = new Float32Array((b.length + (suelto < 0 ? 0 : 1)) >> 1);
    let p = 0;
    for (let i = 0; i < x.length; i++) { const bajo = suelto < 0 ? b[p++] : suelto; suelto = -1; x[i] = ((bajo | b[p++] << 8) << 16 >> 16) / 32768; }
    if (p < b.length) suelto = b[p];
    if (x.length) { hay = true; yield x; }
  }
  if (!hay) throw Error('No puedo escuchar este archivo.');
}
/** De una en una: escuchar gasta, y aquí se está viendo un vídeo */
let cola: Promise<unknown> = Promise.resolve();
export function enFila<T>(f: () => Promise<T>): Promise<T> { const p = cola.then(f, f); cola = p.catch(() => {}); return p; }

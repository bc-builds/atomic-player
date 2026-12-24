/** Cómo se oye. Los mismos números que en Android: android/…/Sonido.kt */
export type Sonido = '' | 'voces' | 'noche';

/** Monta los filtros entre la entrada y la salida. Devuelve cómo soltarlos */
export function filtrar(c: BaseAudioContext, de: AudioNode, a: AudioNode, modo: Sonido): () => void {
  if (!modo) { de.connect(a); return () => de.disconnect(); }
  const filtro = (type: BiquadFilterType, hz: number, gain: number, q = 1) => { const f = c.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.gain.value = gain; f.Q.value = q; return f; };
  const gana = (x: number) => { const g = c.createGain(); g.gain.value = x; return g; };
  const comp = c.createDynamicsCompressor(), entra = gana(1);
  // en estéreo siempre, aunque el vídeo sea mono
  entra.channelCount = 2;
  entra.channelCountMode = 'explicit';
  de.connect(entra);
  let va: AudioNode = entra;
  if (modo === 'voces') {
    // las voces van en el centro, igual en los dos lados: lo que no es igual se baja a la mitad
    const parte = c.createChannelSplitter(2), junta = c.createChannelMerger(2);
    entra.connect(parte);
    for (const i of [0, 1]) for (const j of [0, 1]) { const g = gana(i === j ? .75 : .25); parte.connect(g, i); g.connect(junta, 0, j); }
    const grave = filtro('lowshelf', 160, -5), claro = filtro('peaking', 2500, 5, .8);
    junta.connect(grave).connect(claro);
    va = claro;
  } else { const grave = filtro('lowshelf', 120, -6); entra.connect(grave); va = grave; }
  for (const [k, v] of Object.entries(modo === 'voces' ? { threshold: -24, ratio: 3, knee: 6, attack: .005, release: .25 } : { threshold: -36, ratio: 8, knee: 6, attack: .004, release: .35 })) (comp[k as 'ratio'] as AudioParam).value = v;
  va.connect(comp).connect(a);
  return () => { de.disconnect(); comp.disconnect(); };
}

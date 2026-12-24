// Lo que se cuenta una vez tras actualizar. Las nuevas, arriba y con el número siguiente.
// «pc» y «movil»: lo que ha cambiado en cada uno; si falta, ahí no se enseña nada.
export const NOVEDADES: { n: number; pc?: string[]; movil?: string[] }[] = [
  { n: 4, pc: ['«Frases»: todos los subtítulos a un lado. Busca, salta a una, repítela o para tras cada una. Teclas L, R, A y D.', 'En «Audio»: voces claras y modo noche.'],
    movil: ['«Frases»: todos los subtítulos a la vista. Busca, salta a una, repítela o para tras cada una.', 'En «Audio»: voces claras y modo noche.', 'Desliza para avanzar, brillo (izquierda) y volumen (derecha). Pellizca para llenar la pantalla. «Bloquear» evita toques.'] },
  { n: 3, pc: ['También música y audios: mp3, m4a, flac, wav, ogg… Al acabar uno pone el siguiente de su carpeta.'], movil: ['También música y audios, y siguen sonando con la pantalla apagada.'] },
  { n: 2, pc: ['Las series van juntas: una casilla con todos sus episodios dentro.', 'Al pasar por la barra ves la imagen de ese momento.', 'Marca la intro de una serie en el botón «Intro» y sáltala en todos sus episodios.'],
    movil: ['Las series van juntas: una casilla con todos sus episodios dentro.', 'Al arrastrar por la barra ves la imagen de ese momento.', 'Marca la intro de una serie en el botón «Intro» y sáltala en todos sus episodios.'] },
  { n: 1, pc: ['Primera versión.'], movil: ['Primera versión.'] },
];

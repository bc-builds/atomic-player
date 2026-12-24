// Lo que se cuenta una vez tras actualizar. Las nuevas, arriba y con el número siguiente.
// «pc» y «movil»: lo que ha cambiado en cada uno; si falta, ahí no se enseña nada.
export const NOVEDADES: { n: number; pc?: string[]; movil?: string[] }[] = [
  { n: 2, pc: ['Las series van juntas: una casilla con todos sus episodios dentro.', 'Al pasar por la barra ves la imagen de ese momento.', 'Marca la intro de una serie en el botón «Intro» y sáltala en todos sus episodios.'],
    movil: ['Las series van juntas: una casilla con todos sus episodios dentro.', 'Al arrastrar por la barra ves la imagen de ese momento.', 'Marca la intro de una serie en el botón «Intro» y sáltala en todos sus episodios.'] },
  { n: 1, pc: ['Primera versión.'], movil: ['Primera versión.'] },
];

/** De dónde ha salido un vídeo. Los de las demás apps Atomic se reconocen por su carpeta */
export const ORIGENES = ['download', 'elo', 'send', 'convert', 'sub', 'videos', 'musica', 'descargas', 'carpeta'] as const;
export type Origen = typeof ORIGENES[number];
export const ORIGEN: Record<Origen, string> = { download: 'Download', elo: 'Elo', send: 'Send', convert: 'Convert', sub: 'Sub', videos: 'Vídeos', musica: 'Música', descargas: 'Descargas', carpeta: 'Mis carpetas' };

/** Un momento señalado: tus notas y tus fallos de Atomic Elo */
export interface Marca { t: number; texto: string }
export interface Video {
  id: string; nombre: string; bytes: number; fecha: number; carpeta: string; origen: Origen;
  dur?: number;
  /** Cuando el nombre del archivo no dice nada, como en las partidas de Elo */
  titulo?: string; marcas?: Marca[];
}
export interface Pista { n: number; idioma: string; titulo: string; codec: string }
/** «id» es dentro:N si va metido en el vídeo y fuera:N si es un archivo aparte */
export interface Sub { id: string; idioma: string; nombre: string }
export interface Ficha {
  dur: number; audios: Pista[]; subs: Sub[];
  /** false si Chromium no lo abre tal cual y hay que pasarlo por ffmpeg */
  directo: boolean;
}
export const APPS = ['download', 'sub', 'convert', 'send', 'elo', 'log', 'french'] as const;
export type AppId = typeof APPS[number];
export interface AppAtomic { id: AppId; esta: boolean }
/** Lo que Atomic Log sabe de una serie o peli */
export interface EnLog { tipo: 'serie' | 'peli'; titulo: string; estado: string; nota?: number; temporada?: number; avance?: number; anio?: number }

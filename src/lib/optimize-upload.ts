/**
 * Nome storico usato dai componenti del gestionale. Il compressore vero è in
 * `compress-media.ts`: qui resta solo l'alias, così ogni upload passa dallo
 * stesso punto.
 */
export { prepareUpload as optimizeUpload } from './compress-media';

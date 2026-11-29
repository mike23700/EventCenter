import catalog from './musicCatalog.json';
import { storageUrl } from './media';

/**
 * Musiques d'ambiance proposées (Thème → Musique d'ambiance) : morceaux
 * classiques libres de droits (domaine public ou Creative Commons), servis
 * depuis /music/. Le mariage enregistre « /music/<fichier> » dans audio_url ;
 * une musique envoyée par l'admin garde son chemin dans les fichiers envoyés.
 */
export interface MusicTrack {
  file: string;
  title: string;
  composer: string;
  duration: number; // secondes
  license: string;
  author: string;
  source: string;
}

export const MUSIC_LIBRARY: MusicTrack[] = catalog as MusicTrack[];

const LIBRARY_PREFIX = '/music/';

export function libraryAudioPath(track: MusicTrack): string {
  return `${LIBRARY_PREFIX}${track.file}`;
}

export function isLibraryAudio(path: string | null | undefined): boolean {
  return !!path && path.startsWith(LIBRARY_PREFIX);
}

/** Morceau de la bibliothèque correspondant à audio_url (sinon null). */
export function libraryTrack(path: string | null | undefined): MusicTrack | null {
  if (!isLibraryAudio(path)) return null;
  return MUSIC_LIBRARY.find((t) => libraryAudioPath(t) === path) ?? null;
}

/** URL lisible d'une musique d'ambiance (bibliothèque ou fichier envoyé). */
export function audioUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return isLibraryAudio(path) ? path : storageUrl('media', path);
}

/** Crédit à afficher pour une licence Creative Commons « BY » (attribution obligatoire). */
export function musicCredit(path: string | null | undefined): string | null {
  const t = libraryTrack(path);
  if (!t || !/^CC BY/i.test(t.license)) return null;
  return `Musique : « ${t.title} » (${t.composer}), interprétation ${t.author}, licence ${t.license}`;
}

export function formatDuration(s: number): string {
  return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
}

import { useEffect, useRef, useState } from 'react';
import { Check, Pause, Play } from 'lucide-react';
import { MUSIC_LIBRARY, formatDuration, libraryAudioPath } from '../lib/music';

/**
 * Musiques proposées (Thème → Musique d'ambiance) : écouter un morceau avant
 * de le choisir. Un seul morceau joue à la fois ; « Choisir » le pose comme
 * musique du site (à enregistrer ensuite).
 */
export default function MusicLibraryPicker({
  value,
  onChoose,
}: {
  value: string;
  onChoose: (path: string) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => () => audioRef.current?.pause(), []);

  function toggle(file: string) {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.addEventListener('timeupdate', () => {
        const a = audioRef.current;
        if (a && a.duration) setProgress(a.currentTime / a.duration);
      });
      audioRef.current.addEventListener('ended', () => setPlaying(null));
    }
    const a = audioRef.current;
    if (playing === file) {
      a.pause();
      setPlaying(null);
      return;
    }
    a.src = `/music/${file}`;
    setProgress(0);
    a.play().then(() => setPlaying(file)).catch(() => setPlaying(null));
  }

  return (
    <div className="mt-3">
      <p className="mb-1.5 text-xs font-medium text-ink">Musiques proposées (libres de droits)</p>
      <ul className="divide-y divide-borderlight overflow-hidden rounded-xl border border-borderlight">
        {MUSIC_LIBRARY.map((t) => {
          const path = libraryAudioPath(t);
          const chosen = value === path;
          const isPlaying = playing === t.file;
          return (
            <li key={t.file} className={`relative flex items-center gap-3 px-3 py-2 ${chosen ? 'bg-paper-cream' : 'bg-white'}`}>
              {isPlaying && <span className="absolute bottom-0 left-0 h-0.5 bg-gold transition-all" style={{ width: `${progress * 100}%` }} />}
              <button
                type="button"
                onClick={() => toggle(t.file)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-borderlight text-gold transition hover:border-gold"
                title={isPlaying ? 'Pause' : 'Écouter'}
                aria-label={isPlaying ? `Mettre en pause ${t.title}` : `Écouter ${t.title}`}
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-ink">{t.title}</p>
                <p className="truncate text-[11px] text-ink-secondary">
                  {t.composer} · {formatDuration(t.duration)} · {t.license}
                </p>
              </div>
              {chosen ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-gold"><Check className="h-3.5 w-3.5" /> Choisie</span>
              ) : (
                <button type="button" onClick={() => onChoose(path)} className="btn-outline shrink-0 !px-2.5 !py-1 text-xs">Choisir</button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-1 text-[11px] text-ink-secondary">
        Pour les morceaux sous licence « CC BY », le nom de l'interprète est indiqué discrètement en bas du site, comme
        l'exige la licence.
      </p>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Music2, Pause, Play } from 'lucide-react';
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
  // Liste repliée au départ : on la déroule pour écouter et choisir.
  const [open, setOpen] = useState(false);

  useEffect(() => () => audioRef.current?.pause(), []);

  function toggleOpen() {
    // Replier la liste arrête l'écoute en cours.
    if (open && audioRef.current) {
      audioRef.current.pause();
      setPlaying(null);
    }
    setOpen(!open);
  }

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
    <div className="mt-3 overflow-hidden rounded-xl border border-borderlight">
      <button type="button" onClick={toggleOpen} className="flex w-full items-center gap-2 bg-white px-3 py-2.5 text-left transition hover:bg-paper-cream" aria-expanded={open}>
        <Music2 className="h-4 w-4 text-gold" />
        <span className="flex-1 text-sm font-medium text-ink">
          Choisir parmi nos musiques <span className="font-normal text-ink-secondary">({MUSIC_LIBRARY.length} morceaux libres de droits)</span>
        </span>
        <ChevronDown className={`h-4 w-4 text-ink-secondary transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
      <>
      <ul className="max-h-80 divide-y divide-borderlight overflow-y-auto border-t border-borderlight">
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
      <p className="border-t border-borderlight bg-paper-warm px-3 py-2 text-[11px] text-ink-secondary">
        Pour les morceaux sous licence « CC BY », le nom de l'interprète est indiqué discrètement en bas du site, comme
        l'exige la licence.
      </p>
      </>
      )}
    </div>
  );
}

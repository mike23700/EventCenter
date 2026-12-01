import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, X } from 'lucide-react';

/**
 * Prise de photo avec la webcam (ordinateur) : aperçu en direct, déclencheur,
 * changement de caméra. Sur téléphone, on passe plutôt par l'appareil photo
 * natif (<input capture>), plus simple et qui permet aussi de filmer.
 * La caméra est coupée dès la fermeture de la fenêtre.
 */
export default function CameraCapture({
  accent,
  onCapture,
  onClose,
}: {
  accent: string;
  onCapture: (file: File) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facing, setFacing] = useState<'user' | 'environment'>('user');
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setError('');
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setReady(true);
      } catch (e) {
        const name = e instanceof DOMException ? e.name : '';
        setError(
          name === 'NotAllowedError'
            ? "Accès à la caméra refusé. Autorisez-le dans votre navigateur (icône à gauche de l'adresse), puis réessayez."
            : name === 'NotFoundError'
              ? 'Aucune caméra trouvée sur cet appareil.'
              : "Impossible d'ouvrir la caméra. Utilisez « Choisir dans la galerie »."
        );
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [facing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  function shoot() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    // Caméra avant : l'aperçu est en miroir, la photo est remise à l'endroit comme l'aperçu.
    if (facing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0);
    setFlash(true);
    setTimeout(() => setFlash(false), 180);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        onCapture(new File([blob], `photo-${stamp}.jpg`, { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.9,
    );
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-3" role="dialog" aria-modal="true" aria-label="Prendre une photo">
      <div className="relative w-full max-w-2xl overflow-hidden rounded-2xl bg-black shadow-2xl">
        <button type="button" onClick={onClose} className="absolute right-3 top-3 z-10 rounded-full bg-black/50 p-2 text-white hover:bg-black/70" aria-label="Fermer">
          <X className="h-5 w-5" />
        </button>
        <div className="relative aspect-video w-full bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            className="h-full w-full object-contain"
            style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }}
          />
          {!ready && !error && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Ouverture de la caméra…</p>}
          {error && <p className="absolute inset-0 flex items-center justify-center px-8 text-center text-sm text-white">{error}</p>}
          {flash && <div className="pointer-events-none absolute inset-0 bg-white/80" />}
        </div>
        <div className="flex items-center justify-center gap-6 bg-black px-4 py-4">
          <button
            type="button"
            onClick={() => setFacing(facing === 'user' ? 'environment' : 'user')}
            className="rounded-full bg-white/10 p-3 text-white transition hover:bg-white/20"
            title="Changer de caméra"
            aria-label="Changer de caméra"
          >
            <RefreshCw className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={shoot}
            disabled={!ready}
            className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white transition hover:scale-105 disabled:opacity-40"
            style={{ backgroundColor: accent }}
            aria-label="Prendre la photo"
          >
            <Camera className="h-6 w-6 text-white" />
          </button>
          <span className="w-11" />
        </div>
      </div>
    </div>
  );
}

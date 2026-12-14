import { useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, Video, X } from 'lucide-react';
import { db } from '../../../lib/db';
import { uploadFile, validateGalleryFile } from '../../../lib/media';
import CameraCapture from './CameraCapture';

/**
 * Envoi de photos / vidéos par un invité, de deux façons :
 *  - « Prendre une photo ou vidéo » : appareil photo du téléphone (caméra
 *    arrière, photo ou vidéo au choix) ; sur ordinateur, fenêtre webcam ;
 *  - « Choisir dans la galerie » : une ou plusieurs photos / vidéos existantes.
 * Mis en attente de modération, sauf si la section Galerie est en
 * « publication immédiate » (décidé par le serveur). Partagé entre la section
 * « Galerie » du site et la page galerie dédiée.
 */

/** Écran tactile (téléphone, tablette) : l'appareil photo natif est le plus simple. */
const isTouch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
/** Webcam utilisable (ordinateur, page en https ou sur localhost). */
const hasWebcam = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

function thanks(n: number, published: boolean): string {
  if (n > 1) return published ? `Merci ! ${n} médias publiés dans la galerie.` : `Merci ! ${n} médias envoyés, visibles après validation.`;
  return published ? 'Merci ! Votre média est publié dans la galerie.' : 'Merci ! Votre média sera visible après validation.';
}

export default function GalleryUploadButton({
  weddingId,
  weddingSlug,
  accent,
  autoPublish = false,
  onSent,
}: {
  weddingId: string;
  weddingSlug: string;
  accent: string;
  autoPublish?: boolean;
  /** Appelé après un envoi réussi (ex. recharger la galerie en publication immédiate). */
  onSent?: () => void;
}) {
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState('');
  const [webcamOpen, setWebcamOpen] = useState(false);
  const [cameraChoice, setCameraChoice] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);

  async function send(files: File[]) {
    if (files.length === 0) return;
    for (const f of files) {
      const sizeError = validateGalleryFile(f);
      if (sizeError) {
        setError(files.length > 1 ? `« ${f.name} » : ${sizeError}` : sizeError);
        return;
      }
    }
    setError('');
    setUploading({ done: 0, total: files.length });
    let ok = 0;
    try {
      for (const file of files) {
        const type = file.type.startsWith('video') ? 'video' : 'image';
        const path = await uploadFile(file, { bucket: 'media', folder: `weddings/${weddingSlug}/galerie-invites` });
        // Statut (« en attente » ou publié) et auteur sont fixés par le serveur.
        const { error } = await db.from('media').insert({ wedding_id: weddingId, type, storage_path: path });
        if (error) throw error;
        ok++;
        setUploading({ done: ok, total: files.length });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Envoi impossible');
    } finally {
      setUploading(null);
      if (photoInput.current) photoInput.current.value = '';
      if (videoInput.current) videoInput.current.value = '';
      if (galleryInput.current) galleryInput.current.value = '';
      if (ok > 0) {
        setSent((n) => n + ok);
        onSent?.();
      }
    }
  }

  function openCamera() {
    if (isTouch()) setCameraChoice(true);
    else if (hasWebcam()) setWebcamOpen(true);
    else setError('Aucune caméra détectée sur cet appareil. Utilisez « Choisir dans la galerie ».');
  }

  function takePhoto() {
    setCameraChoice(false);
    photoInput.current?.click();
  }

  function takeVideo() {
    setCameraChoice(false);
    videoInput.current?.click();
  }

  const busy = uploading !== null;
  const pill = 'flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition disabled:opacity-60';

  return (
    <div className="flex flex-col items-center gap-3">
      {/* Appareil photo natif (téléphone) : un champ par mode, car Android
          n'ouvre la caméra que si « accept » ne contient qu'un seul type. */}
      <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => send(Array.from(e.target.files ?? []))} />
      <input ref={videoInput} type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => send(Array.from(e.target.files ?? []))} />
      <input ref={galleryInput} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => send(Array.from(e.target.files ?? []))} />

      <div className="flex flex-col items-stretch gap-2 sm:flex-row">
        <button type="button" onClick={openCamera} disabled={busy} className={`${pill} text-white hover:opacity-85`} style={{ backgroundColor: accent }}>
          <Camera className="h-4 w-4" />
          Prendre une photo ou vidéo
        </button>
        <button type="button" onClick={() => galleryInput.current?.click()} disabled={busy} className={`${pill} border hover:opacity-75`} style={{ borderColor: accent, color: accent }}>
          <ImagePlus className="h-4 w-4" />
          Choisir dans la galerie
        </button>
      </div>

      {busy && (
        <p className="flex items-center gap-2 text-sm" style={{ color: accent }}>
          <Loader2 className="h-4 w-4 animate-spin" />
          Envoi… {uploading.total > 1 ? `${uploading.done} / ${uploading.total}` : ''}
        </p>
      )}
      {!busy && sent > 0 && (
        <p className="flex items-center gap-2 rounded-full px-5 py-2 text-sm" style={{ backgroundColor: `${accent}22`, color: accent }}>
          <Check className="h-4 w-4" />
          {thanks(sent, autoPublish)}
        </p>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}

      {cameraChoice && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Prendre une photo ou une vidéo"
          onClick={() => setCameraChoice(false)}
        >
          <div className="w-full max-w-xs rounded-2xl bg-white p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2 px-1">
              <p className="text-sm font-medium text-ink">Prendre avec l'appareil photo</p>
              <button
                type="button"
                onClick={() => setCameraChoice(false)}
                className="rounded-full p-1.5 text-ink-secondary transition hover:bg-paper-warm"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                onClick={takePhoto}
                className="flex items-center gap-3 rounded-xl border border-borderlight px-4 py-3 text-left text-sm font-medium text-ink transition hover:bg-paper-warm"
              >
                <Camera className="h-5 w-5" style={{ color: accent }} />
                Photo
              </button>
              <button
                type="button"
                onClick={takeVideo}
                className="flex items-center gap-3 rounded-xl border border-borderlight px-4 py-3 text-left text-sm font-medium text-ink transition hover:bg-paper-warm"
              >
                <Video className="h-5 w-5" style={{ color: accent }} />
                Vidéo
              </button>
            </div>
          </div>
        </div>
      )}

      {webcamOpen && (
        <CameraCapture
          accent={accent}
          onClose={() => setWebcamOpen(false)}
          onCapture={(file) => {
            setWebcamOpen(false);
            send([file]);
          }}
        />
      )}
    </div>
  );
}

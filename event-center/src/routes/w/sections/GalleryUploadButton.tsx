import { useRef, useState } from 'react';
import { Camera, Check, ImagePlus, Loader2, Video, X } from 'lucide-react';
import { db } from '../../../lib/db';
import {
  galleryFileKey,
  gallerySendFailureMessage,
  keepUnsentGalleryItems,
  mergeGalleryQueue,
  uploadFile,
  validateGalleryFile,
  type GalleryQueueItem,
} from '../../../lib/media';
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

function sendErrorMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
    return (e as { message: string }).message;
  }
  return 'Envoi impossible';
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
  const [queue, setQueue] = useState<GalleryQueueItem[]>([]);
  const photoInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);

  async function uploadOne(file: File) {
    const type = file.type.startsWith('video') ? 'video' : 'image';
    const path = await uploadFile(file, { bucket: 'media', folder: `weddings/${weddingSlug}/galerie-invites` });
    // Statut (« en attente » ou publié) et auteur sont fixés par le serveur.
    const { error: insertError } = await db.from('media').insert({ wedding_id: weddingId, type, storage_path: path });
    if (insertError) throw insertError;
  }

  async function sendFiles(files: File[], fromQueue: boolean) {
    if (files.length === 0 || sending.current) return;
    sending.current = true;
    try {
      setError('');
      setUploading({ done: 0, total: files.length });
      const sentKeys: string[] = [];
      const failures: { name: string; message: string }[] = [];
      let ok = 0;
      for (const file of files) {
        try {
          await uploadOne(file);
          ok++;
          sentKeys.push(galleryFileKey(file));
          setUploading({ done: ok, total: files.length });
        } catch (e) {
          failures.push({ name: file.name, message: sendErrorMessage(e) });
        }
      }
      setUploading(null);
      if (photoInput.current) photoInput.current.value = '';
      if (videoInput.current) videoInput.current.value = '';
      if (galleryInput.current) galleryInput.current.value = '';
      if (fromQueue) setQueue((current) => keepUnsentGalleryItems(current, sentKeys));
      if (ok > 0) {
        setSent((n) => n + ok);
        onSent?.();
      }
      if (failures.length > 0) {
        setError(files.length === 1 && !fromQueue ? failures[0].message : gallerySendFailureMessage(ok, failures));
      }
    } finally {
      sending.current = false;
    }
  }

  async function send(files: File[]) {
    if (files.length === 0) return;
    const accepted: File[] = [];
    const rejected: { name: string; message: string }[] = [];
    for (const file of files) {
      const sizeError = validateGalleryFile(file);
      if (sizeError) rejected.push({ name: file.name, message: sizeError });
      else accepted.push(file);
    }
    if (accepted.length === 0) {
      setError(files.length === 1 ? rejected[0].message : gallerySendFailureMessage(0, rejected));
      return;
    }
    await sendFiles(accepted, false);
    if (rejected.length > 0) {
      setError(gallerySendFailureMessage(accepted.length, rejected));
    }
  }

  async function sendQueue() {
    const ready = queue.filter((item) => !item.error).map((item) => item.file);
    await sendFiles(ready, true);
  }

  function addFromGallery(files: File[]) {
    if (files.length === 0) return;
    setError('');
    setQueue((current) => mergeGalleryQueue(current, files));
  }

  function removeFromQueue(file: File) {
    const key = galleryFileKey(file);
    setQueue((current) => current.filter((item) => galleryFileKey(item.file) !== key));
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
  const readyCount = queue.filter((item) => !item.error).length;
  const pill = 'flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition disabled:opacity-60';

  return (
    <div className="flex flex-col items-center gap-3">
      {/* Appareil photo natif (téléphone) : un champ par mode, car Android
          n'ouvre la caméra que si « accept » ne contient qu'un seul type. */}
      <input ref={photoInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => send(Array.from(e.target.files ?? []))} />
      <input ref={videoInput} type="file" accept="video/*" capture="environment" className="hidden" onChange={(e) => send(Array.from(e.target.files ?? []))} />
      <input
        ref={galleryInput}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          addFromGallery(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />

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

      {!busy && queue.length > 0 && (
        <div className="w-full max-w-sm rounded-2xl border border-borderlight bg-white p-3 text-left shadow-sm">
          <p className="px-1 text-sm font-medium text-ink">{queue.length} médias prêts</p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {queue.map((item) => (
              <li key={galleryFileKey(item.file)} className="flex items-start gap-2 rounded-xl px-1 py-1">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink">{item.file.name}</p>
                  {item.error && <p className="text-xs text-red-600">{item.error}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => removeFromQueue(item.file)}
                  className="rounded-full p-1 text-ink-secondary transition hover:bg-paper-warm"
                  aria-label={`Retirer ${item.file.name}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => galleryInput.current?.click()}
              className={`${pill} border hover:opacity-75`}
              style={{ borderColor: accent, color: accent }}
            >
              Ajouter d'autres
            </button>
            <button
              type="button"
              onClick={() => sendQueue()}
              disabled={readyCount === 0}
              className={`${pill} text-white hover:opacity-85`}
              style={{ backgroundColor: accent }}
            >
              Envoyer {readyCount} médias
            </button>
          </div>
        </div>
      )}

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

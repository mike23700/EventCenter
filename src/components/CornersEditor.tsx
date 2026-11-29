import { useRef, useState } from 'react';
import { FlipHorizontal2, FlipVertical2, Loader2, Plus, RotateCw, Trash2, UploadCloud, X } from 'lucide-react';
import { storageUrl, uploadFile } from '../lib/media';
import {
  DECOR_SLOT_LABELS,
  decorImageStyle,
  defaultDecorItem,
  type CornerRotation,
  type CornersConfig,
  type DecorItem,
  type DecorSlot,
  type DecorZone,
} from '../lib/siteOptions';

/**
 * Thème → « Décors » :
 *  1. on envoie ses images (bouquets, feuillages, dorures…) dans la bibliothèque ;
 *  2. sur l'aperçu de la page de garde ou du site, on clique un emplacement
 *     (4 coins, milieux des bords, bandeaux pleine largeur en haut / en bas) ;
 *  3. sous l'aperçu, on lui pose une image de la bibliothèque (ou une nouvelle),
 *     puis on la tourne, la retourne ou la retire.
 */

const ZONES: { id: DecorZone; label: string; note: string }[] = [
  { id: 'intro', label: 'Page de garde', note: "L'écran d'ouverture" },
  { id: 'site', label: 'Site', note: 'Haut et côtés : premier bloc · bas : dernier bloc' },
];

const ACCEPT = 'image/png,image/webp,image/gif,image/jpeg';

export default function CornersEditor({
  value,
  onChange,
  folder,
}: {
  value: CornersConfig;
  onChange: (v: CornersConfig) => void;
  folder: string;
}) {
  const [selected, setSelected] = useState<{ zone: DecorZone; slot: DecorSlot } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  // Une image envoyée depuis le panneau d'un emplacement y est posée directement.
  const assignAfterUpload = useRef(false);

  const set = (patch: Partial<CornersConfig>) => onChange({ ...value, ...patch });
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-xs font-medium transition ${active ? 'border-gold bg-gold text-white' : 'border-borderlight bg-white text-ink-secondary hover:border-gold/50'}`;

  const current = selected ? value[selected.zone][selected.slot] : undefined;

  function setSlot(zone: DecorZone, slot: DecorSlot, item: DecorItem | undefined, base = value): CornersConfig {
    const slots = { ...base[zone] };
    if (item) slots[slot] = item;
    else delete slots[slot];
    return { ...base, [zone]: slots };
  }

  function updateCurrent(patch: Partial<DecorItem>) {
    if (!selected || !current) return;
    onChange(setSlot(selected.zone, selected.slot, { ...current, ...patch }));
  }

  function assign(src: string, base = value) {
    if (!selected) return;
    const prev = base[selected.zone][selected.slot];
    // On garde l'orientation déjà réglée si on change seulement d'image.
    const item = prev ? { ...prev, src } : defaultDecorItem(selected.slot, src);
    onChange(setSlot(selected.zone, selected.slot, item, base));
  }

  /** Pose l'image de l'emplacement choisi sur les 4 coins de la même zone, orientée vers chacun. */
  function copyToCorners() {
    if (!selected || !current) return;
    let next = value;
    for (const slot of ['tl', 'tr', 'bl', 'br'] as DecorSlot[]) {
      next = setSlot(selected.zone, slot, { ...defaultDecorItem(slot, current.src), rotate: current.rotate }, next);
    }
    onChange(next);
  }

  async function upload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setError('');
    const added: string[] = [];
    try {
      for (const file of Array.from(files)) {
        if (!ACCEPT.split(',').includes(file.type)) throw new Error(`« ${file.name} » : PNG, WebP, GIF ou JPEG uniquement.`);
        added.push(await uploadFile(file, { bucket: 'media', folder: `${folder}/decors` }));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Envoi impossible');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
    if (added.length === 0) return;
    const next = { ...value, library: [...value.library, ...added] };
    if (assignAfterUpload.current && selected) assign(added[0], next);
    else onChange(next);
    assignAfterUpload.current = false;
  }

  /** Retire une image de la bibliothèque et de tous les emplacements qui l'utilisent. */
  function removeFromLibrary(src: string) {
    const strip = (zone: DecorZone) =>
      Object.fromEntries(Object.entries(value[zone]).filter(([, it]) => it?.src !== src));
    onChange({ ...value, library: value.library.filter((x) => x !== src), intro: strip('intro'), site: strip('site') });
  }

  function pickFile(assignToSlot: boolean) {
    assignAfterUpload.current = assignToSlot;
    fileRef.current?.click();
  }

  const usedCount = (src: string) =>
    [...Object.values(value.intro), ...Object.values(value.site)].filter((it) => it?.src === src).length;

  return (
    <div className="space-y-5 rounded-xl border border-borderlight p-4">
      <div>
        <p className="font-medium text-ink">Décors (images)</p>
        <p className="text-xs text-ink-secondary">
          Envoyez vos images dans la bibliothèque, puis cliquez un emplacement sur l'aperçu (coins, milieux des bords,
          bandeaux pleine largeur) pour y poser une image, la tourner ou la retourner. Chaque emplacement peut avoir
          une image différente.
        </p>
      </div>

      <input ref={fileRef} type="file" accept={ACCEPT} multiple className="hidden" onChange={(e) => upload(e.target.files)} />

      {/* 1. Bibliothèque */}
      <div>
        <p className="label">Bibliothèque d'images</p>
        <div className="flex flex-wrap gap-2">
          {value.library.map((src) => {
            const url = storageUrl('media', src);
            const uses = usedCount(src);
            return (
              <div key={src} className="group relative h-20 w-20 overflow-hidden rounded-lg border border-borderlight bg-paper-warm">
                {url && <img src={url} alt="" className="h-full w-full object-contain p-1" />}
                {uses > 0 && (
                  <span className="absolute bottom-1 left-1 rounded-full bg-gold px-1.5 text-[10px] font-medium text-white" title={`Utilisée sur ${uses} emplacement(s)`}>
                    ×{uses}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeFromLibrary(src)}
                  className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-600 shadow sm:hidden sm:group-hover:block"
                  title="Retirer de la bibliothèque (et des emplacements)"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => pickFile(false)}
            disabled={uploading}
            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-borderlight bg-paper-warm text-ink-secondary transition hover:border-gold hover:text-gold"
          >
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <UploadCloud className="h-5 w-5" />}
            <span className="text-[10px] font-medium">{uploading ? 'Envoi…' : 'Ajouter'}</span>
          </button>
        </div>
        <p className="mt-1 text-[11px] text-ink-secondary">
          PNG transparent conseillé, carré 800 × 800 px, motif tourné vers le coin HAUT-GAUCHE (il est retourné
          automatiquement vers chaque coin). Pour un bandeau : image large, ex. 1600 × 400 px.
        </p>
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      </div>

      {/* 2. Aperçus cliquables */}
      <div>
        <p className="label">Emplacements — cliquez pour choisir</p>
        <div className="flex flex-wrap justify-center gap-6">
          {ZONES.map((z) => (
            <PreviewScreen
              key={z.id}
              zone={z.id}
              label={z.label}
              note={z.note}
              value={value}
              selected={selected?.zone === z.id ? selected.slot : null}
              onSelect={(slot) => setSelected({ zone: z.id, slot })}
            />
          ))}
        </div>
      </div>

      {/* 3. Réglage de l'emplacement choisi */}
      {selected ? (
        <div className="space-y-3 rounded-xl border border-gold/40 bg-paper-cream p-4">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-medium text-ink">
              {ZONES.find((z) => z.id === selected.zone)?.label} — {DECOR_SLOT_LABELS[selected.slot]}
            </p>
            <button type="button" onClick={() => setSelected(null)} className="text-ink-secondary hover:text-ink" title="Fermer">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div>
            <p className="mb-1.5 text-xs text-ink-secondary">Image :</p>
            <div className="flex flex-wrap gap-2">
              {value.library.map((src) => {
                const url = storageUrl('media', src);
                const active = current?.src === src;
                return (
                  <button
                    key={src}
                    type="button"
                    onClick={() => assign(src)}
                    className={`h-14 w-14 overflow-hidden rounded-lg border-2 bg-white transition ${active ? 'border-gold' : 'border-borderlight hover:border-gold/50'}`}
                    title="Poser cette image"
                  >
                    {url && <img src={url} alt="" className="h-full w-full object-contain p-0.5" />}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => pickFile(true)}
                disabled={uploading}
                className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-borderlight bg-white text-ink-secondary transition hover:border-gold hover:text-gold"
                title="Envoyer une nouvelle image pour cet emplacement"
              >
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {current ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-outline !py-1.5 text-xs" onClick={() => updateCurrent({ rotate: (((current.rotate + 90) % 360) as CornerRotation) })}>
                <RotateCw className="h-3.5 w-3.5" /> Tourner d'un quart de tour{current.rotate ? ` (${current.rotate}°)` : ''}
              </button>
              <button type="button" className={`btn-outline !py-1.5 text-xs ${current.flipX ? '!border-gold !text-gold' : ''}`} onClick={() => updateCurrent({ flipX: !current.flipX })}>
                <FlipHorizontal2 className="h-3.5 w-3.5" /> Miroir
              </button>
              <button type="button" className={`btn-outline !py-1.5 text-xs ${current.flipY ? '!border-gold !text-gold' : ''}`} onClick={() => updateCurrent({ flipY: !current.flipY })}>
                <FlipVertical2 className="h-3.5 w-3.5" /> Retourner
              </button>
              {['tl', 'tr', 'bl', 'br'].includes(selected.slot) && (
                <button type="button" className="btn-outline !py-1.5 text-xs" onClick={copyToCorners} title="Même image sur les 4 coins de cette zone, orientée vers chaque coin">
                  Copier sur les 4 coins
                </button>
              )}
              <button
                type="button"
                className="btn-outline !py-1.5 text-xs hover:!border-red-300 hover:!text-red-600"
                onClick={() => onChange(setSlot(selected.zone, selected.slot, undefined))}
              >
                <Trash2 className="h-3.5 w-3.5" /> Retirer
              </button>
            </div>
          ) : (
            <p className="text-xs text-ink-secondary">Aucune image ici : choisissez-en une ci-dessus.</p>
          )}
        </div>
      ) : (
        <p className="rounded-lg bg-paper-warm px-3 py-2 text-xs text-ink-secondary">
          Cliquez un emplacement en pointillés sur l'un des aperçus pour y poser une image.
        </p>
      )}

      {/* Réglages communs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="label">Taille des cadres (coins et bords)</label>
          <div className="flex gap-1.5">
            {([['sm', 'Petit'], ['md', 'Moyen'], ['lg', 'Grand']] as const).map(([id, label]) => (
              <button key={id} type="button" className={chip(value.size === id)} onClick={() => set({ size: id })}>{label}</button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-ink-secondary">
            {value.size === 'sm' ? '80 px sur téléphone, 112 px sur ordinateur' : value.size === 'md' ? '112 px sur téléphone, 176 px sur ordinateur' : '144 px sur téléphone, 240 px sur ordinateur'} (carré).
          </p>
        </div>
        <div>
          <label className="label">Hauteur des bandeaux</label>
          <div className="flex gap-1.5">
            {([['sm', 'Fine'], ['md', 'Moyenne'], ['lg', 'Haute']] as const).map(([id, label]) => (
              <button key={id} type="button" className={chip(value.bannerHeight === id)} onClick={() => set({ bannerHeight: id })}>{label}</button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-ink-secondary">
            {value.bannerHeight === 'sm' ? '56 px sur téléphone, 80 px sur ordinateur' : value.bannerHeight === 'md' ? '80 px sur téléphone, 128 px sur ordinateur' : '112 px sur téléphone, 176 px sur ordinateur'} ; toute la largeur, image recadrée sans déformation.
          </p>
        </div>
        <div>
          <label className="label">Opacité : {value.opacity}%</label>
          <input type="range" min={30} max={100} step={5} value={value.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} className="w-full accent-gold" />
        </div>
      </div>
    </div>
  );
}

/** Hauteur des bandeaux dans l'aperçu (à l'échelle de l'écran de 11 rem). */
const PREVIEW_BANNER_H: Record<CornersConfig['bannerHeight'], string> = { sm: 'h-7', md: 'h-10', lg: 'h-14' };

/** Position des zones cliquables sur l'écran d'aperçu (cadres de 3,5 rem). */
const BOX_POS: Record<Exclude<DecorSlot, 'top' | 'bottom'>, string> = {
  tl: 'left-0 top-0',
  tc: 'left-1/2 top-0 -translate-x-1/2',
  tr: 'right-0 top-0',
  ml: 'left-0 top-1/2 -translate-y-1/2',
  mr: 'right-0 top-1/2 -translate-y-1/2',
  bl: 'bottom-0 left-0',
  bc: 'bottom-0 left-1/2 -translate-x-1/2',
  br: 'bottom-0 right-0',
};

function PreviewScreen({
  zone,
  label,
  note,
  value,
  selected,
  onSelect,
}: {
  zone: DecorZone;
  label: string;
  note: string;
  value: CornersConfig;
  selected: DecorSlot | null;
  onSelect: (slot: DecorSlot) => void;
}) {
  const slots = value[zone];
  const opacity = value.opacity / 100;
  const ring = (slot: DecorSlot) =>
    selected === slot ? 'outline outline-2 outline-gold bg-gold/10' : 'outline-dashed outline-1 outline-gold/40 hover:bg-gold/10';

  /** Bandeau : barre cliquable sur toute la largeur, au-dessus ou au-dessous de l'écran. */
  const bannerBar = (slot: 'top' | 'bottom') => {
    const has = !!slots[slot];
    return (
      <button
        type="button"
        onClick={() => onSelect(slot)}
        className={`flex h-7 w-full items-center justify-center gap-1 rounded-md text-[10px] font-medium uppercase tracking-wider transition ${
          selected === slot ? 'bg-gold text-white' : has ? 'bg-gold/15 text-gold' : 'border border-dashed border-gold/50 text-gold/80 hover:bg-gold/10'
        }`}
        title={DECOR_SLOT_LABELS[slot]}
      >
        {slot === 'top' ? '▲' : '▼'} Bandeau {slot === 'top' ? 'du haut' : 'du bas'} {has ? '· posé' : ''}
      </button>
    );
  };

  /** Image d'un bandeau, en pleine largeur dans l'écran (sous les cadres). */
  const bannerImage = (slot: 'top' | 'bottom') => {
    const it = slots[slot];
    const url = it ? storageUrl('media', it.src) : null;
    if (!url || !it) return null;
    return (
      <img
        src={url}
        alt=""
        className={`pointer-events-none absolute inset-x-0 z-[1] block w-full ${PREVIEW_BANNER_H[value.bannerHeight]} ${slot === 'top' ? 'top-0' : 'bottom-0'} ${selected === slot ? 'outline outline-2 outline-gold' : ''}`}
        style={{ opacity, objectFit: 'cover', ...decorImageStyle(slot, it) }}
      />
    );
  };

  return (
    <div className="w-44 space-y-1.5 text-center">
      {bannerBar('top')}
      <div className="relative h-80 w-44 overflow-hidden rounded-2xl border-4 border-ink/80 bg-paper-warm">
        <p className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center font-display text-sm text-ink">Camille &amp; Jean</p>
        {bannerImage('top')}
        {bannerImage('bottom')}
        {(Object.keys(BOX_POS) as (keyof typeof BOX_POS)[]).map((slot) => {
          const it = slots[slot];
          const url = it ? storageUrl('media', it.src) : null;
          return (
            <button
              key={slot}
              type="button"
              onClick={() => onSelect(slot)}
              className={`absolute z-[2] h-14 w-14 ${BOX_POS[slot]} ${ring(slot)}`}
              title={DECOR_SLOT_LABELS[slot]}
            >
              {url && it && (
                <img src={url} alt="" className="h-full w-full object-contain" style={{ opacity, ...decorImageStyle(slot, it) }} />
              )}
            </button>
          );
        })}
      </div>
      {bannerBar('bottom')}
      <p className="mt-1 text-xs font-medium text-ink">{label}</p>
      <p className="text-[10px] text-ink-secondary">{note}</p>
    </div>
  );
}

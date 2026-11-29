import type { CSSProperties } from 'react';
import { storageUrl } from '../../lib/media';
import { decorImageStyle, type CornersConfig, type DecorSlot, type DecorSlots } from '../../lib/siteOptions';

/**
 * Décors (Thème → Décors) posés sur un bloc :
 *   - coins et milieux de bord : un CADRE CARRÉ FIXE collé au coin ou au bord,
 *     l'image y est ajustée sans déformation (`object-fit: contain`) et calée
 *     contre son coin / son bord, après rotation et retournements ;
 *   - bandeaux du haut / du bas : l'image en pleine largeur, à la hauteur réglée
 *     (Fine / Moyenne / Haute), recadrée sans déformation et calée contre son bord.
 * Rien ne capte les clics (pointer-events: none).
 */

const BOX: Record<CornersConfig['size'], string> = {
  sm: 'h-20 w-20 sm:h-28 sm:w-28',
  md: 'h-28 w-28 sm:h-44 sm:w-44',
  lg: 'h-36 w-36 sm:h-60 sm:w-60',
};

/** Hauteur minimale d'un bloc qui porte des décors (au moins celle du cadre). */
export const CORNER_MIN_H: Record<CornersConfig['size'], string> = {
  sm: 'min-h-[5rem] sm:min-h-[7rem]',
  md: 'min-h-[7rem] sm:min-h-[11rem]',
  lg: 'min-h-[9rem] sm:min-h-[15rem]',
};

/** Hauteur des bandeaux pleine largeur (l'image est recadrée en hauteur, jamais déformée). */
export const BANNER_H: Record<CornersConfig['bannerHeight'], string> = {
  sm: 'h-14 sm:h-20',
  md: 'h-20 sm:h-32',
  lg: 'h-28 sm:h-44',
};

/** Marge à laisser sous / sur le contenu d'un bloc qui porte un bandeau. */
export const BANNER_PAD_BOTTOM: Record<CornersConfig['bannerHeight'], string> = {
  sm: 'pb-16 sm:pb-24',
  md: 'pb-24 sm:pb-36',
  lg: 'pb-32 sm:pb-48',
};

/** Position du cadre dans le bloc. */
const PLACE: Record<Exclude<DecorSlot, 'top' | 'bottom'>, CSSProperties> = {
  tl: { top: 0, left: 0 },
  tc: { top: 0, left: '50%', transform: 'translateX(-50%)' },
  tr: { top: 0, right: 0 },
  ml: { top: '50%', left: 0, transform: 'translateY(-50%)' },
  mr: { top: '50%', right: 0, transform: 'translateY(-50%)' },
  bl: { bottom: 0, left: 0 },
  bc: { bottom: 0, left: '50%', transform: 'translateX(-50%)' },
  br: { bottom: 0, right: 0 },
};

export default function CornerDecor({
  corners,
  slots,
  className = '',
}: {
  corners: CornersConfig;
  /** Emplacements à afficher (voir decorAt). */
  slots: DecorSlots;
  className?: string;
}) {
  const entries = (Object.entries(slots) as [DecorSlot, NonNullable<DecorSlots[DecorSlot]>][])
    .map(([slot, item]) => ({ slot, item, src: storageUrl('media', item.src) }))
    .filter((e): e is typeof e & { src: string } => !!e.src);
  if (entries.length === 0) return null;
  const opacity = corners.opacity / 100;

  return (
    <>
      {entries.map(({ slot, item, src }) => {
        const look = decorImageStyle(slot, item);
        if (slot === 'top' || slot === 'bottom') {
          return (
            <div
              key={slot}
              aria-hidden
              data-decor
              className={`pointer-events-none absolute inset-x-0 z-[1] select-none overflow-hidden ${BANNER_H[corners.bannerHeight]} ${className}`}
              style={{ [slot]: 0, opacity }}
            >
              <img src={src} alt="" draggable={false} loading="lazy" decoding="async" className="block h-full w-full" style={{ objectFit: 'cover', ...look }} />
            </div>
          );
        }
        return (
          <div
            key={slot}
            aria-hidden
            data-decor
            className={`pointer-events-none absolute z-[1] select-none ${BOX[corners.size]} ${className}`}
            style={{ ...PLACE[slot], opacity }}
          >
            <img
              src={src}
              alt=""
              draggable={false}
              loading="lazy"
              decoding="async"
              style={{ width: '100%', height: '100%', objectFit: 'contain', ...look }}
            />
          </div>
        );
      })}
    </>
  );
}

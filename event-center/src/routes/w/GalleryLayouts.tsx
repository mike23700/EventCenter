import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, TouchEvent } from 'react';
import { ChevronLeft, ChevronRight, Play } from 'lucide-react';
import type { Media } from '../../types/database';
import type { TemplateDef } from '../../lib/templates';
import { mediaUrl } from '../../lib/media';
import { ShimmerImage } from '../../components/Skeleton';

/**
 * Dispositions de la galerie (réglage « Disposition » de la section Galerie),
 * utilisées sur la page galerie dédiée et, si activé, directement sur le site.
 * Un clic sur un média l'ouvre dans la visionneuse (onOpen).
 */
export type GalleryLayout = 'grid' | 'mosaic' | 'masonry' | 'carousel' | 'coverflow' | 'polaroid' | 'film' | 'marquee';

export const GALLERY_LAYOUTS: { id: GalleryLayout; label: string; hint: string }[] = [
  { id: 'grid', label: 'Grille', hint: 'Vignettes carrées, toutes de la même taille' },
  { id: 'mosaic', label: 'Mosaïque', hint: 'Une grande photo, puis des petites, en alternance' },
  { id: 'masonry', label: 'Colonnes', hint: 'Photos entières, proportions d’origine (style Pinterest)' },
  { id: 'carousel', label: 'Diaporama', hint: 'Une grande photo, flèches et vignettes dessous' },
  { id: 'coverflow', label: 'Carrousel 3D', hint: 'La photo du centre en avant, les autres inclinées sur les côtés' },
  { id: 'polaroid', label: 'Polaroïds', hint: 'Cadres blancs légèrement inclinés, comme sur une table' },
  { id: 'film', label: 'Pellicule', hint: 'Bande horizontale qu’on fait glisser du doigt' },
  { id: 'marquee', label: 'Défilement continu', hint: 'Deux rangées qui défilent seules, en boucle' },
];

export function readGalleryLayout(v: unknown): GalleryLayout {
  return GALLERY_LAYOUTS.some((l) => l.id === v) ? (v as GalleryLayout) : 'grid';
}

/** Nombre de médias affichés dans la section Galerie du site (les plus récents). */
export const GALLERY_MAX_ON_SITE_CHOICES = [4, 6, 8, 12, 18, 24, 36, 60] as const;
export const GALLERY_MAX_ON_SITE_DEFAULT = 12;
export function readGalleryMaxOnSite(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 60 ? n : GALLERY_MAX_ON_SITE_DEFAULT;
}

type Props = {
  items: Media[];
  layout: GalleryLayout;
  tpl: TemplateDef;
  accent: string;
  onOpen: (index: number) => void;
};

export default function GalleryView(props: Props) {
  switch (props.layout) {
    case 'mosaic': return <Mosaic {...props} />;
    case 'masonry': return <Masonry {...props} />;
    case 'carousel': return <Carousel {...props} />;
    case 'coverflow': return <Coverflow {...props} />;
    case 'polaroid': return <Polaroid {...props} />;
    case 'film': return <Film {...props} />;
    case 'marquee': return <Marquee {...props} />;
    default: return <Grid {...props} />;
  }
}

/** Vignette d'un média (image, ou vidéo avec icône lecture), remplit son cadre. */
function Thumb({ m, fit = 'cover', natural = false }: { m: Media; fit?: 'cover' | 'contain'; natural?: boolean }) {
  const src = mediaUrl(m);
  if (!src) return null;
  const cls = natural ? 'block h-auto w-full' : `h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`;
  if (m.type === 'video') {
    return (
      <>
        <video src={src} className={cls} muted playsInline preload="metadata" />
        <span className="absolute inset-0 flex items-center justify-center bg-black/20 transition group-hover:bg-black/30">
          <Play className="h-8 w-8 text-white" fill="white" />
        </span>
      </>
    );
  }
  // Shimmer dans le cadre tant que la photo se charge, puis fondu.
  return (
    <ShimmerImage
      src={src}
      alt=""
      draggable={false}
      wrapperClassName={natural ? 'w-full' : 'h-full w-full'}
      placeholderHeight={natural ? '9rem' : undefined}
      className={`${cls} transition duration-500 group-hover:scale-[1.03]`}
    />
  );
}

function Grid({ items, tpl, onOpen }: Props) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
      {items.map((m, i) => (
        <button key={m.id} onClick={() => onOpen(i)} className="group relative aspect-square overflow-hidden rounded-xl" style={{ border: `1px solid ${tpl.palette.border}` }} aria-label="Agrandir le média">
          <Thumb m={m} />
        </button>
      ))}
    </div>
  );
}

/** Motif de 6 cases : une grande (2×2) puis des petites, en alternant le côté. */
function Mosaic({ items, tpl, onOpen }: Props) {
  return (
    <div className="grid auto-rows-[7.5rem] grid-flow-dense grid-cols-3 gap-2 sm:auto-rows-[11rem] sm:grid-cols-4 sm:gap-3">
      {items.map((m, i) => {
        const k = i % 6;
        const big = k === 0 || k === 4;
        const wide = k === 3;
        return (
          <button
            key={m.id}
            onClick={() => onOpen(i)}
            className={`group relative overflow-hidden rounded-xl ${big ? 'col-span-2 row-span-2' : wide ? 'col-span-2' : ''}`}
            style={{ border: `1px solid ${tpl.palette.border}` }}
            aria-label="Agrandir le média"
          >
            <Thumb m={m} />
          </button>
        );
      })}
    </div>
  );
}

function Masonry({ items, tpl, onOpen }: Props) {
  return (
    <div className="columns-2 gap-3 sm:columns-3">
      {items.map((m, i) => (
        <button key={m.id} onClick={() => onOpen(i)} className="group relative mb-3 block w-full break-inside-avoid overflow-hidden rounded-xl" style={{ border: `1px solid ${tpl.palette.border}` }} aria-label="Agrandir le média">
          <Thumb m={m} natural />
        </button>
      ))}
    </div>
  );
}

/** Index courant avec navigation circulaire et glissement du doigt. */
function useSlider(count: number) {
  const [index, setIndex] = useState(0);
  const startX = useRef<number | null>(null);
  const go = (d: number) => setIndex((i) => (i + d + count) % count);
  const swipe = {
    onTouchStart: (e: TouchEvent) => { startX.current = e.touches[0].clientX; },
    onTouchEnd: (e: TouchEvent) => {
      if (startX.current === null) return;
      const dx = e.changedTouches[0].clientX - startX.current;
      startX.current = null;
      if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
    },
  };
  return { index: Math.min(index, Math.max(0, count - 1)), setIndex, go, swipe };
}

function Arrow({ dir, onClick, accent }: { dir: 'prev' | 'next'; onClick: () => void; accent: string }) {
  const Icon = dir === 'prev' ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={dir === 'prev' ? 'Précédent' : 'Suivant'}
      className={`absolute top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 shadow-md transition hover:bg-white ${dir === 'prev' ? 'left-2' : 'right-2'}`}
      style={{ color: accent }}
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}

function Carousel({ items, tpl, accent, onOpen }: Props) {
  const { index, setIndex, go, swipe } = useSlider(items.length);
  const m = items[index];
  if (!m) return null;
  return (
    <div>
      <div className="relative overflow-hidden rounded-2xl" style={{ border: `1px solid ${tpl.palette.border}`, backgroundColor: tpl.palette.surface }} {...swipe}>
        <button key={m.id} onClick={() => onOpen(index)} className="group relative block aspect-[4/3] w-full animate-[etanFade_.45s_ease]" aria-label="Agrandir le média">
          <Thumb m={m} fit="contain" />
        </button>
        {items.length > 1 && (
          <>
            <Arrow dir="prev" onClick={() => go(-1)} accent={accent} />
            <Arrow dir="next" onClick={() => go(1)} accent={accent} />
          </>
        )}
        <span className="absolute bottom-2 right-3 rounded-full bg-black/45 px-2 py-0.5 text-[11px] text-white">{index + 1} / {items.length}</span>
      </div>
      {items.length > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {items.map((t, i) => (
            <button
              key={t.id}
              onClick={() => setIndex(i)}
              className="group relative h-16 w-16 flex-none overflow-hidden rounded-lg transition"
              style={{ outline: i === index ? `2px solid ${accent}` : 'none', outlineOffset: 2, opacity: i === index ? 1 : 0.65 }}
              aria-label={`Photo ${i + 1}`}
            >
              <Thumb m={t} />
            </button>
          ))}
        </div>
      )}
      <style>{'@keyframes etanFade { from { opacity: 0 } to { opacity: 1 } }'}</style>
    </div>
  );
}

function Coverflow({ items, accent, onOpen }: Props) {
  const { index, go, setIndex, swipe } = useSlider(items.length);
  return (
    <div className="relative h-[19rem] overflow-hidden sm:h-[25rem]" style={{ perspective: '1100px' }} {...swipe}>
      {items.map((m, i) => {
        // Écart circulaire au centre (−n … +n).
        let d = i - index;
        const n = items.length;
        if (d > n / 2) d -= n;
        if (d < -n / 2) d += n;
        const hidden = Math.abs(d) > 3;
        const style: CSSProperties = {
          transform: `translateX(calc(-50% + ${d * 58}%)) translateZ(${-Math.abs(d) * 140}px) rotateY(${d === 0 ? 0 : d < 0 ? 42 : -42}deg)`,
          zIndex: 20 - Math.abs(d),
          opacity: hidden ? 0 : 1 - Math.abs(d) * 0.18,
          pointerEvents: hidden ? 'none' : 'auto',
          transition: 'transform .55s cubic-bezier(.2,.7,.2,1), opacity .55s',
        };
        return (
          <button
            key={m.id}
            onClick={() => (d === 0 ? onOpen(i) : setIndex(i))}
            className="group absolute left-1/2 top-4 h-[16rem] w-[12rem] overflow-hidden rounded-2xl shadow-xl sm:h-[21rem] sm:w-[16rem]"
            style={style}
            aria-label={d === 0 ? 'Agrandir le média' : `Photo ${i + 1}`}
          >
            <Thumb m={m} />
          </button>
        );
      })}
      {items.length > 1 && (
        <>
          <Arrow dir="prev" onClick={() => go(-1)} accent={accent} />
          <Arrow dir="next" onClick={() => go(1)} accent={accent} />
        </>
      )}
    </div>
  );
}

function Polaroid({ items, onOpen }: Props) {
  const tilt = [-4, 3, -2, 5, -5, 2, 4, -3];
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-6 py-2 sm:gap-x-6">
      {items.map((m, i) => (
        <button
          key={m.id}
          onClick={() => onOpen(i)}
          className="group w-[44%] max-w-[13rem] bg-white p-2 pb-8 shadow-lg transition duration-300 hover:z-10 hover:rotate-0 hover:scale-105 sm:w-[13rem] sm:p-3 sm:pb-10"
          style={{ transform: `rotate(${tilt[i % tilt.length]}deg)` }}
          aria-label="Agrandir le média"
        >
          <span className="relative block aspect-square overflow-hidden bg-neutral-100">
            <Thumb m={m} />
          </span>
        </button>
      ))}
    </div>
  );
}

function Film({ items, tpl, onOpen }: Props) {
  return (
    <div className="rounded-xl bg-neutral-900 px-2 py-4 shadow-inner">
      <div className="h-2.5 bg-[repeating-linear-gradient(90deg,transparent_0_10px,#f5f5f4_10px_20px)] opacity-80" />
      <div className="my-2 flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1">
        {items.map((m, i) => (
          <button key={m.id} onClick={() => onOpen(i)} className="group relative h-44 w-60 flex-none snap-center overflow-hidden rounded sm:h-56 sm:w-80" style={{ border: `1px solid ${tpl.palette.border}` }} aria-label="Agrandir le média">
            <Thumb m={m} />
          </button>
        ))}
      </div>
      <div className="h-2.5 bg-[repeating-linear-gradient(90deg,transparent_0_10px,#f5f5f4_10px_20px)] opacity-80" />
    </div>
  );
}

/** Deux rangées qui défilent en sens inverse ; la liste est doublée pour boucler sans saut. */
function Marquee({ items, onOpen }: Props) {
  const [paused, setPaused] = useState(false);
  const half = Math.ceil(items.length / 2);
  const rows = items.length > 3 ? [items.slice(0, half), items.slice(half)] : [items];
  const reduce = usePrefersReducedMotion();
  return (
    <div className="space-y-3 overflow-hidden" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <style>{'@keyframes etanMarquee { from { transform: translateX(0) } to { transform: translateX(-50%) } }'}</style>
      {rows.map((row, r) => (
        <div
          key={r}
          className={`flex w-max gap-3 ${reduce ? 'overflow-x-auto' : ''}`}
          style={reduce ? undefined : {
            animation: `etanMarquee ${Math.max(20, row.length * 5)}s linear infinite`,
            animationDirection: r === 1 ? 'reverse' : 'normal',
            animationPlayState: paused ? 'paused' : 'running',
          }}
        >
          {(reduce ? row : [...row, ...row]).map((m, k) => (
            <button key={`${m.id}-${k}`} onClick={() => onOpen(items.indexOf(m))} className="group relative h-36 w-52 flex-none overflow-hidden rounded-xl sm:h-44 sm:w-64" aria-label="Agrandir le média">
              <Thumb m={m} />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function usePrefersReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return undefined;
    setReduce(mq.matches);
    const on = () => setReduce(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return reduce;
}

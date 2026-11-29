import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ImgHTMLAttributes } from 'react';

/**
 * Shimmers (effets de chargement animés) : à la place des contenus pendant
 * qu'ils se chargent, pour que le site ne paraisse jamais vide.
 * Style : classe `.etan-shimmer` (src/index.css).
 */

export function Skeleton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden className={`etan-shimmer rounded-md ${className}`} style={style} />;
}

/** Quelques lignes de texte. */
export function SkeletonLines({ lines = 3, className = '' }: { lines?: number; className?: string }) {
  return (
    <div className={`space-y-2 ${className}`} aria-hidden>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className="h-3" style={{ width: `${i === lines - 1 ? 60 : 92 - i * 6}%` }} />
      ))}
    </div>
  );
}

/** Page d'administration en chargement : titre, puis cartes. */
export function AdminPageSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-6" role="status" aria-label="Chargement">
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-3 w-80 max-w-full" />
      </div>
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 rounded-xl border border-borderlight bg-white p-4">
            <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
            <SkeletonLines lines={2} className="flex-1" />
            <Skeleton className="hidden h-8 w-20 sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Lignes d'une liste en chargement (sans titre). */
export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" role="status" aria-label="Chargement">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 rounded-xl border border-borderlight bg-white p-4">
          <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
          <SkeletonLines lines={2} className="flex-1" />
        </div>
      ))}
    </div>
  );
}

/** Écran complet en chargement (connexion vérifiée, espace admin / client). */
export function ShellSkeleton() {
  return (
    <div className="flex min-h-screen bg-paper-warm" role="status" aria-label="Chargement">
      <div className="hidden w-60 shrink-0 space-y-3 border-r border-borderlight p-5 md:block">
        <Skeleton className="mb-6 h-8 w-32" />
        {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-8 w-full" />)}
      </div>
      <div className="flex-1 p-6 sm:p-10">
        <AdminPageSkeleton />
      </div>
    </div>
  );
}

/** Site public en chargement : couverture, noms, date, puis un bloc de texte. */
export function SiteSkeleton() {
  return (
    <div className="min-h-screen bg-paper-warm" role="status" aria-label="Chargement de l'invitation">
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-5 px-6">
        <Skeleton className="h-3 w-44" />
        <Skeleton className="h-12 w-72 max-w-full rounded-lg" />
        <Skeleton className="h-3 w-36" />
        <Skeleton className="mt-6 h-11 w-52 rounded-full" />
      </div>
      <div className="mx-auto max-w-xl space-y-4 px-6 pb-16">
        <Skeleton className="mx-auto h-6 w-40" />
        <SkeletonLines lines={4} />
      </div>
    </div>
  );
}

/** Grille de vignettes en chargement (galerie). */
export function GalleryGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4" role="status" aria-label="Chargement des photos">
      {Array.from({ length: count }, (_, i) => (
        <Skeleton key={i} className="aspect-square rounded-xl" />
      ))}
    </div>
  );
}

/** Page publique dédiée (galerie, livre d'or) en chargement. */
export function PublicPageSkeleton({ grid = true }: { grid?: boolean }) {
  return (
    <div className="mx-auto min-h-screen max-w-5xl bg-paper-warm px-6 py-14" role="status" aria-label="Chargement">
      <Skeleton className="h-3 w-28" />
      <div className="mt-8 flex flex-col items-center gap-3">
        <Skeleton className="h-6 w-6 rounded-full" />
        <Skeleton className="h-9 w-56" />
        <Skeleton className="h-3 w-72 max-w-full" />
        <Skeleton className="mt-5 h-10 w-60 rounded-full" />
      </div>
      <div className="mt-10">{grid ? <GalleryGridSkeleton /> : <SkeletonLines lines={6} />}</div>
    </div>
  );
}

/**
 * Image avec shimmer : le reflet s'affiche dans son cadre tant qu'elle se
 * charge, puis elle apparaît en fondu. Déjà en cache → affichée directement.
 */
export function ShimmerImage({
  wrapperClassName = '',
  wrapperStyle,
  className = '',
  style,
  onLoad,
  placeholderHeight,
  ...img
}: ImgHTMLAttributes<HTMLImageElement> & {
  wrapperClassName?: string;
  wrapperStyle?: CSSProperties;
  /** Hauteur réservée pendant le chargement seulement (image sans proportions fixées). */
  placeholderHeight?: string;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  // Image déjà dans le cache du navigateur : « complete » avant même le rendu.
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setLoaded(true);
  }, [img.src]);
  return (
    <span
      className={`relative block ${loaded ? '' : 'etan-shimmer'} ${wrapperClassName}`}
      style={{ ...wrapperStyle, minHeight: loaded ? wrapperStyle?.minHeight : placeholderHeight ?? wrapperStyle?.minHeight }}
    >
      <img
        ref={ref}
        loading="lazy"
        decoding="async"
        {...img}
        className={`etan-img-fade ${className}`}
        style={{ ...style, opacity: loaded ? (style?.opacity ?? 1) : 0 }}
        onLoad={(e) => {
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={() => setLoaded(true)}
      />
    </span>
  );
}

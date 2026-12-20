import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Image as ImageIcon, ArrowRight } from 'lucide-react';
import type { SectionProps } from './types';
import { asRecord, str } from './types';
import { SectionShell } from './shell';
import GalleryUploadButton from './GalleryUploadButton';
import { useTextStyle } from '../../../lib/textStyles';
import { db } from '../../../lib/db';
import type { Media } from '../../../types/database';
import GalleryView, { readGalleryLayout, readGalleryMaxOnSite } from '../GalleryLayouts';
import Lightbox from '../Lightbox';
import { useCachedQuery } from '../../../lib/swrCache';
import { GalleryGridSkeleton } from '../../../components/Skeleton';

/**
 * Section « Galerie » sur le site principal : un bouton pour déposer une
 * photo/vidéo et un bouton vers la galerie publique dédiée (`/w/:slug/galerie`).
 * Si « Afficher les photos sur le site » est coché, les derniers médias
 * publiés s'affichent aussi ici, dans la disposition choisie.
 * Contenu : { title, intro, auto_publish, layout, show_on_site, max_on_site }
 */
export default function Gallery({ content, accent, tpl, wedding }: SectionProps) {
  const c = asRecord(content);
  const title = str(c, 'title') || 'Galerie';
  const intro = str(c, 'intro') || "Photos et vidéos de l'évènement — ajoutez les vôtres !";
  const { palette } = tpl;
  const ts = useTextStyle();
  const autoPublish = c['auto_publish'] === true;
  const showOnSite = c['show_on_site'] === true;
  const layout = readGalleryLayout(c['layout']);
  // Les N plus récents (réglable dans l'admin, 12 par défaut) ; la page galerie reste la vue complète.
  const max = readGalleryMaxOnSite(c['max_on_site']);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  // Derniers médias publiés : copie de la dernière visite, puis rafraîchie.
  const media = useCachedQuery<Media[]>(showOnSite ? `gallery-section:${wedding.id}:${max}` : null, async () => {
    const { data, error } = await db
      .from('media')
      .select('*')
      .eq('wedding_id', wedding.id)
      .eq('status', 'published')
      .order('created_at', { ascending: false })
      .limit(max);
    if (error) throw new Error(error.message);
    return (data ?? []) as Media[];
  });
  const items = media.data ?? [];

  return (
    <SectionShell tpl={tpl} accent={accent}>
      <div className="mx-auto max-w-3xl px-6 py-16 text-center">
        <ImageIcon className="mx-auto h-6 w-6" style={{ color: accent }} />
        <h2 className="mt-2 font-display tpl-display text-3xl sm:text-4xl font-bold" style={{ color: palette.ink, ...ts('title') }}>
          {title}
        </h2>
        <p className="mt-2 tpl-body" style={{ color: palette.muted, ...ts('subtitle') }}>{intro}</p>

        <div className="mt-8 flex flex-col items-center gap-4">
          <GalleryUploadButton
            weddingId={wedding.id}
            weddingSlug={wedding.slug}
            accent={accent}
            autoPublish={autoPublish}
            onSent={() => autoPublish && media.refresh()}
          />

          <Link
            to={`/w/${wedding.slug}/galerie`}
            className="inline-flex items-center gap-2 rounded-full border px-6 py-2.5 text-sm font-medium transition hover:opacity-75"
            style={{ borderColor: accent, color: accent, ...ts('button') }}
          >
            Voir la galerie
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
      {showOnSite && media.loading && items.length === 0 && (
        <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
          <GalleryGridSkeleton count={4} />
        </div>
      )}
      {showOnSite && items.length > 0 && (
        <div className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">
          <GalleryView items={items} layout={layout} tpl={tpl} accent={accent} onOpen={setOpenIndex} />
        </div>
      )}
      {openIndex !== null && (
        <Lightbox items={items} index={openIndex} onClose={() => setOpenIndex(null)} onNavigate={setOpenIndex} />
      )}
    </SectionShell>
  );
}

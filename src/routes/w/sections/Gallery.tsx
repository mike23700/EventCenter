import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Image as ImageIcon, ArrowRight } from 'lucide-react';
import type { SectionProps } from './types';
import { asRecord, str } from './types';
import { SectionShell } from './shell';
import GalleryUploadButton from './GalleryUploadButton';
import { useTextStyle } from '../../../lib/textStyles';
import { db } from '../../../lib/db';
import type { Media } from '../../../types/database';
import GalleryView, { readGalleryLayout } from '../GalleryLayouts';
import Lightbox from '../Lightbox';

/**
 * Section « Galerie » sur le site principal : un bouton pour déposer une
 * photo/vidéo et un bouton vers la galerie publique dédiée (`/w/:slug/galerie`).
 * Si « Afficher les photos sur le site » est coché, les derniers médias
 * publiés s'affichent aussi ici, dans la disposition choisie.
 * Contenu : { title, intro, auto_publish, layout, show_on_site, max_items }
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
  const max = typeof c['max_items'] === 'number' && c['max_items'] > 0 ? (c['max_items'] as number) : 12;
  const [items, setItems] = useState<Media[]>([]);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!showOnSite) return undefined;
    let active = true;
    (async () => {
      const { data } = await db
        .from('media')
        .select('*')
        .eq('wedding_id', wedding.id)
        .eq('status', 'published')
        .order('created_at', { ascending: false })
        .limit(max);
      if (active) setItems((data ?? []) as Media[]);
    })();
    return () => {
      active = false;
    };
  }, [showOnSite, wedding.id, max, reloadKey]);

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
            onSent={() => autoPublish && setReloadKey((k) => k + 1)}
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

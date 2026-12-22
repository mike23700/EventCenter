import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Image as ImageIcon } from 'lucide-react';
import { db } from '../../lib/db';
import type { Media, Section } from '../../types/database';
import { useWeddingBySlug } from './useWeddingBySlug';
import WeddingThemeShell from './WeddingThemeShell';
import GalleryUploadButton from './sections/GalleryUploadButton';
import { weddingTemplate } from '../../lib/themeLook';
import Lightbox from './Lightbox';
import GalleryView, { readGalleryLayout } from './GalleryLayouts';
import { asRecord, str } from './sections/types';
import { useCachedQuery } from '../../lib/swrCache';
import { PublicPageSkeleton } from '../../components/Skeleton';

/**
 * Galerie publique dédiée : /w/:slug/galerie.
 * Accessible depuis un bouton sur le site principal (section « Galerie »)
 * ou directement via le QR code généré côté client/admin. N'affiche que
 * les médias déjà validés ; les invités peuvent y déposer les leurs,
 * qui restent en attente de modération avant publication.
 */
export default function GalleryPage() {
  const { wedding, loading: weddingLoading } = useWeddingBySlug();
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  // Médias publiés + réglages de la section Galerie (titre, disposition,
  // publication immédiate) : copie de la dernière visite, puis rafraîchie.
  const gallery = useCachedQuery<{ items: Media[]; section: Record<string, unknown> }>(
    wedding ? `gallery:${wedding.id}` : null,
    async () => {
      const [media, secs] = await Promise.all([
        db
          .from('media')
          .select('*')
          .eq('wedding_id', wedding!.id)
          .eq('status', 'published')
          .order('created_at', { ascending: false }),
        db.from<Section>('sections').select('*').eq('wedding_id', wedding!.id).eq('type', 'gallery'),
      ]);
      if (media.error || secs.error) throw new Error((media.error ?? secs.error)!.message);
      return { items: (media.data ?? []) as Media[], section: asRecord((secs.data ?? [])[0]?.content) };
    },
  );
  const items = gallery.data?.items ?? [];
  const gallerySection = gallery.data?.section ?? {};
  const loading = gallery.loading;

  if (weddingLoading || (wedding && loading)) return <PublicPageSkeleton />;

  if (!wedding) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-paper-warm px-6 text-center">
        <p className="font-display text-4xl font-bold text-gold">Ce lien n'est pas disponible.</p>
        <Link to="/" className="btn-primary mt-6">Accueil</Link>
      </div>
    );
  }

  const tpl = weddingTemplate(wedding);
  const { palette } = tpl;
  const accent = (wedding.theme && typeof wedding.theme === 'object'
    ? (wedding.theme as Record<string, unknown>)['primaryColor'] as string
    : undefined) ?? palette.accent;

  const autoPublish = gallerySection['auto_publish'] === true;
  const layout = readGalleryLayout(gallerySection['layout']);

  return (
    <WeddingThemeShell wedding={wedding}>
      <div className="mx-auto max-w-5xl px-6 py-14">
        <Link
          to={`/w/${wedding.slug}`}
          className="inline-flex items-center gap-2 text-sm tpl-body"
          style={{ color: palette.muted }}
        >
          <ArrowLeft className="h-4 w-4" /> Retour au site
        </Link>

        <div className="mt-6 text-center">
          <ImageIcon className="mx-auto h-6 w-6" style={{ color: accent }} />
          <h1 className="mt-2 font-display tpl-display text-3xl sm:text-4xl font-bold" style={{ color: palette.ink }}>
            {str(gallerySection, 'title') || 'Galerie'}
          </h1>
          <p className="mt-2 tpl-body" style={{ color: palette.muted }}>
            {str(gallerySection, 'intro') || "Photos et vidéos de l'évènement — ajoutez les vôtres !"}
          </p>
        </div>

        <div className="mt-8 flex justify-center">
          <GalleryUploadButton
            weddingId={wedding.id}
            weddingSlug={wedding.slug}
            accent={accent}
            autoPublish={autoPublish}
            onSent={() => autoPublish && gallery.refresh()}
          />
        </div>

        {items.length === 0 ? (
          <p className="mt-10 text-center text-sm tpl-body" style={{ color: palette.muted }}>
            Aucun média publié pour l'instant.
          </p>
        ) : (
          <div className="mt-10">
            <GalleryView items={items} layout={layout} tpl={tpl} accent={accent} onOpen={setOpenIndex} />
          </div>
        )}
      </div>

      {openIndex !== null && (
        <Lightbox
          items={items}
          index={openIndex}
          onClose={() => setOpenIndex(null)}
          onNavigate={setOpenIndex}
        />
      )}
    </WeddingThemeShell>
  );
}

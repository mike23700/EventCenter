import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { db } from '../../lib/db';
import type { Wedding } from '../../types/database';
import { TEMPLATE_DEFS } from '../../lib/templates';

/** Paramètre d'URL de l'aperçu d'un modèle (Thème → « Aperçu ») : rien n'est enregistré. */
export const TEMPLATE_PREVIEW_PARAM = 'apercu_modele';

/**
 * Aperçu d'un modèle : le mariage est affiché comme si ce modèle venait d'être
 * choisi (même règle que Thème → choisir un modèle) : ses couleurs, son fond,
 * ses polices et son animation ; le contenu reste celui du mariage.
 */
function withTemplatePreview(wedding: Wedding, templateId: string | null): Wedding {
  if (!templateId || !TEMPLATE_DEFS.some((t) => t.id === templateId)) return wedding;
  const theme = wedding.theme && typeof wedding.theme === 'object' && !Array.isArray(wedding.theme)
    ? { ...(wedding.theme as Record<string, unknown>) }
    : {};
  for (const k of ['primaryColor', 'look', 'displayFont', 'bodyFont', 'displayFontScale', 'bodyFontScale', 'ambient']) delete theme[k];
  return { ...wedding, template: templateId, theme: theme as Wedding['theme'] };
}

/**
 * Charge un mariage par son slug public (RLS : renvoie null si le mariage
 * est inactif ou hors période d'accès). Partagé entre `/w/:slug` et les
 * pages dédiées (ex. `/w/:slug/galerie`).
 */
export function useWeddingBySlug(): { wedding: Wedding | null; loading: boolean } {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const previewTemplate = params.get(TEMPLATE_PREVIEW_PARAM);
  const [wedding, setWedding] = useState<Wedding | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    (async () => {
      const { data, error } = await db.from('weddings').select('*').eq('slug', slug).maybeSingle();
      if (!active) return;
      // Une erreur technique (droits DB, réseau…) ne doit pas se confondre
      // silencieusement avec "mariage inactif / hors période" : elle reste
      // visible en console pour le diagnostic.
      if (error) console.error('[useWeddingBySlug]', error.message);
      setWedding(data ? withTemplatePreview(data, previewTemplate) : data);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [slug, previewTemplate]);

  return { wedding, loading };
}

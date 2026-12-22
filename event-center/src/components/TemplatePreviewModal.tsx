import { useEffect, useState } from 'react';
import { Check, Monitor, Smartphone, X } from 'lucide-react';
import { getTemplate } from '../lib/templates';
import { TEMPLATE_PREVIEW_PARAM } from '../routes/w/useWeddingBySlug';

/**
 * Aperçu d'un modèle avant de le choisir (Thème) : le site du mariage, avec
 * son contenu, affiché dans ce modèle. Rien n'est enregistré tant qu'on ne
 * clique pas « Choisir ce modèle » puis « Enregistrer ».
 */
export default function TemplatePreviewModal({
  slug,
  templateId,
  selected,
  onChoose,
  onClose,
}: {
  slug: string;
  templateId: string;
  selected: boolean;
  onChoose: () => void;
  onClose: () => void;
}) {
  const [width, setWidth] = useState<'mobile' | 'desktop'>('mobile');
  const tpl = getTemplate(templateId);
  const url = `/w/${slug}?${TEMPLATE_PREVIEW_PARAM}=${encodeURIComponent(templateId)}`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Aperçu du modèle ${tpl.label}`}>
      <div className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center gap-3 border-b border-borderlight px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-ink">Aperçu : {tpl.label}</p>
            <p className="text-xs text-ink-secondary">Votre site avec ce modèle (couleurs, fond, polices, animation). Rien n'est enregistré.</p>
          </div>
          <div className="flex rounded-lg border border-borderlight bg-white p-0.5">
            {([['mobile', Smartphone, 'Mobile'], ['desktop', Monitor, 'Bureau']] as const).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setWidth(id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${width === id ? 'bg-gold text-white' : 'text-ink-secondary hover:text-ink'}`}
              >
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              onChoose();
              onClose();
            }}
            disabled={selected}
            className="btn-primary"
          >
            <Check className="h-4 w-4" /> {selected ? 'Modèle actuel' : 'Choisir ce modèle'}
          </button>
          <button type="button" onClick={onClose} className="btn-outline !px-2" title="Fermer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-hidden bg-paper-warm p-3">
          <div className={`mx-auto h-full overflow-hidden rounded-xl border border-borderlight bg-white shadow-sm transition-all ${width === 'mobile' ? 'max-w-[400px]' : 'max-w-none'}`}>
            <iframe
              key={templateId}
              src={url}
              title={`Aperçu du modèle ${tpl.label}`}
              className="h-[72vh] w-full"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

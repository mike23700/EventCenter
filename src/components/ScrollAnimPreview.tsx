import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { SCROLL_ANIM_CSS, type ScrollAnimConfig } from '../lib/scrollAnimations';

const DURATION = { slow: 1100, normal: 750, fast: 450 } as const;

/**
 * Aperçu des animations au défilement (Thème) : une mini-section d'exemple
 * (titre, texte, photo, bouton) jouée avec le réglage choisi ; rejouée à
 * chaque changement et avec le bouton « Rejouer ».
 */
export default function ScrollAnimPreview({ config, accent }: { config: ScrollAnimConfig; accent: string }) {
  const [run, setRun] = useState(0);
  const [state, setState] = useState<'out' | 'in'>('in');
  const timer = useRef<number>();

  useEffect(() => {
    if (config.kind === 'none') {
      setState('in');
      return undefined;
    }
    setState('out');
    // Deux images d'affichage : l'état « caché » est peint avant de lancer l'animation.
    timer.current = window.setTimeout(() => setState('in'), 350);
    return () => window.clearTimeout(timer.current);
  }, [config.kind, config.target, config.speed, run]);

  const duration = DURATION[config.speed];
  const anim = (i: number) =>
    config.kind === 'none' || config.target === 'blocks'
      ? {}
      : {
          className: 'etan-anim',
          'data-anim-kind': config.kind,
          'data-anim-state': state,
          style: { transitionDuration: `${duration}ms`, transitionDelay: `${i * 90}ms` },
        };
  const block =
    config.kind !== 'none' && config.target === 'blocks'
      ? { className: 'etan-anim', 'data-anim-kind': config.kind, 'data-anim-state': state, style: { transitionDuration: `${duration}ms` } }
      : {};

  return (
    <div className="space-y-2">
      <style>{SCROLL_ANIM_CSS}</style>
      <div className="flex items-center justify-between">
        <p className="label !mb-0">Aperçu</p>
        <button type="button" onClick={() => setRun((r) => r + 1)} disabled={config.kind === 'none'} className="btn-outline !px-2.5 !py-1 text-xs">
          <RotateCcw className="h-3.5 w-3.5" /> Rejouer
        </button>
      </div>
      <div className="overflow-hidden rounded-xl border border-borderlight bg-paper-warm p-4" style={{ perspective: '800px' }}>
        <div {...block}>
          <div className="mx-auto max-w-xs space-y-3 text-center">
            <p {...anim(0)} className={`font-display text-lg text-ink ${anim(0).className ?? ''}`}>Notre histoire</p>
            <p {...anim(1)} className={`text-xs text-ink-secondary ${anim(1).className ?? ''}`}>
              Les éléments apparaissent ainsi quand le visiteur fait défiler le site.
            </p>
            <div {...anim(2)} className={`mx-auto h-20 w-32 rounded-lg ${anim(2).className ?? ''}`} style={{ ...anim(2).style, background: `linear-gradient(135deg, ${accent}55, ${accent})` }} />
            <span {...anim(3)} className={`inline-block rounded-full px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-white ${anim(3).className ?? ''}`} style={{ ...anim(3).style, backgroundColor: accent }}>
              Réserver ma place
            </span>
          </div>
        </div>
      </div>
      {config.kind === 'none' && <p className="text-xs text-ink-secondary">Aucune animation : tout s'affiche directement.</p>}
    </div>
  );
}

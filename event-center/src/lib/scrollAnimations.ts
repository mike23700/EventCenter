import { useEffect } from 'react';
import type { Json } from '../types/database';

/**
 * Animations au défilement du site public : les blocs, ou chaque élément
 * (titres, textes, images, boutons…), apparaissent quand on les fait défiler.
 * Réglage général dans Thème (`theme.scrollAnim`), et réglage propre à une
 * section dans « Animation à l'apparition » (`content.anim`), qui l'emporte.
 *
 * On anime avec les propriétés CSS `translate`, `scale` et `rotate` (et non
 * `transform`) pour ne jamais écraser une transformation déjà posée sur un
 * élément (photo inclinée, cadre polaroïd…).
 */

export type ScrollAnimKind =
  | 'none' | 'fade' | 'fade-up' | 'fade-down' | 'slide-left' | 'slide-right'
  | 'zoom-in' | 'zoom-out' | 'flip' | 'blur' | 'rise-rotate';

export const SCROLL_ANIMS: { id: ScrollAnimKind; label: string }[] = [
  { id: 'none', label: 'Aucune' },
  { id: 'fade', label: 'Fondu' },
  { id: 'fade-up', label: 'Monte en fondu' },
  { id: 'fade-down', label: 'Descend en fondu' },
  { id: 'slide-left', label: 'Glisse depuis la droite' },
  { id: 'slide-right', label: 'Glisse depuis la gauche' },
  { id: 'zoom-in', label: 'Zoom avant' },
  { id: 'zoom-out', label: 'Zoom arrière' },
  { id: 'flip', label: 'Bascule (3D)' },
  { id: 'blur', label: 'Flou qui se précise' },
  { id: 'rise-rotate', label: 'Monte en tournant' },
];

export interface ScrollAnimConfig {
  kind: ScrollAnimKind;
  target: 'blocks' | 'elements'; // blocs entiers, ou chaque élément l'un après l'autre
  speed: 'slow' | 'normal' | 'fast';
  repeat: boolean;               // rejouer à chaque passage
}

export const DEFAULT_SCROLL_ANIM: ScrollAnimConfig = { kind: 'none', target: 'elements', speed: 'normal', repeat: false };

const isKind = (v: unknown): v is ScrollAnimKind => SCROLL_ANIMS.some((a) => a.id === v);

export function readScrollAnim(theme: Json | unknown): ScrollAnimConfig {
  const t = theme && typeof theme === 'object' && !Array.isArray(theme) ? (theme as Record<string, unknown>) : {};
  const a = t.scrollAnim && typeof t.scrollAnim === 'object' ? (t.scrollAnim as Record<string, unknown>) : {};
  return {
    kind: isKind(a.kind) ? a.kind : DEFAULT_SCROLL_ANIM.kind,
    target: a.target === 'blocks' ? 'blocks' : 'elements',
    speed: a.speed === 'slow' || a.speed === 'fast' ? a.speed : 'normal',
    repeat: a.repeat === true,
  };
}

/** Animation propre à une section : « auto » = celle du Thème. */
export function readSectionAnim(content: unknown): ScrollAnimKind | 'auto' {
  const c = content && typeof content === 'object' && !Array.isArray(content) ? (content as Record<string, unknown>) : {};
  return isKind(c.anim) ? c.anim : 'auto';
}

const DURATION = { slow: 1100, normal: 750, fast: 450 } as const;

/** Éléments animés un par un en mode « chaque élément ». */
const ELEMENT_SELECTOR = 'h1, h2, h3, h4, p, img, video, figure, blockquote, li, a, button, form, iframe, [data-anim]';

export const SCROLL_ANIM_CSS = `
.etan-anim { transition-property: opacity, translate, scale, rotate, filter; transition-timing-function: cubic-bezier(.2,.7,.2,1); }
.etan-anim[data-anim-state="out"] { opacity: 0; }
.etan-anim[data-anim-state="out"][data-anim-kind="fade-up"] { translate: 0 2.25rem; }
.etan-anim[data-anim-state="out"][data-anim-kind="fade-down"] { translate: 0 -2.25rem; }
.etan-anim[data-anim-state="out"][data-anim-kind="slide-left"] { translate: 3rem 0; }
.etan-anim[data-anim-state="out"][data-anim-kind="slide-right"] { translate: -3rem 0; }
.etan-anim[data-anim-state="out"][data-anim-kind="zoom-in"] { scale: .85; }
.etan-anim[data-anim-state="out"][data-anim-kind="zoom-out"] { scale: 1.12; }
.etan-anim[data-anim-state="out"][data-anim-kind="flip"] { rotate: x 75deg; }
.etan-anim[data-anim-state="out"][data-anim-kind="blur"] { filter: blur(10px); }
.etan-anim[data-anim-state="out"][data-anim-kind="rise-rotate"] { translate: 0 2rem; rotate: -6deg; }
@media (prefers-reduced-motion: reduce) {
  .etan-anim, .etan-anim[data-anim-state="out"] { opacity: 1 !important; translate: none !important; scale: none !important; rotate: none !important; filter: none !important; transition: none !important; }
}
`;

/**
 * Pose les animations sur le site : chaque bloc `[data-anim-root]` porte son
 * animation (`data-anim-root="<kind|auto>"`). Relancé quand `deps` changent
 * (sections chargées, page de garde fermée…).
 */
export function useScrollAnimations(config: ScrollAnimConfig, enabled: boolean, deps: unknown[]) {
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === 'undefined') return undefined;
    const roots = Array.from(document.querySelectorAll<HTMLElement>('[data-anim-root]'));
    const animated: HTMLElement[] = [];
    const duration = DURATION[config.speed];

    for (const root of roots) {
      const own = root.dataset.animRoot;
      const kind: ScrollAnimKind = isKind(own) ? own : config.kind;
      if (kind === 'none') continue;
      let targets: HTMLElement[];
      if (config.target === 'blocks') {
        targets = [root];
      } else {
        const all = Array.from(root.querySelectorAll<HTMLElement>(ELEMENT_SELECTOR)).filter(
          (el) => !el.closest('[aria-hidden="true"], [data-decor], [data-no-anim]') && el.offsetParent !== null,
        );
        // Un élément déjà animé par un parent animé n'est pas animé deux fois.
        targets = all.filter((el) => !all.some((p) => p !== el && p.contains(el)));
        if (targets.length === 0) targets = [root];
      }
      targets.forEach((el, i) => {
        el.classList.add('etan-anim');
        el.dataset.animKind = kind;
        el.style.transitionDuration = `${duration}ms`;
        // Décalage léger entre éléments voisins (au plus 0,6 s).
        el.style.transitionDelay = config.target === 'elements' ? `${Math.min(i % 8, 6) * 90}ms` : '0ms';
        el.dataset.animState = 'out';
        animated.push(el);
      });
    }
    if (animated.length === 0) return undefined;

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const el = e.target as HTMLElement;
          if (e.isIntersecting) {
            el.dataset.animState = 'in';
            if (!config.repeat) io.unobserve(el);
          } else if (config.repeat && e.boundingClientRect.top > 0) {
            // Rejoue seulement en revenant par le bas (pas d'élément qui disparaît au-dessus).
            el.dataset.animState = 'out';
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    );
    animated.forEach((el) => io.observe(el));

    return () => {
      io.disconnect();
      for (const el of animated) {
        el.classList.remove('etan-anim');
        delete el.dataset.animState;
        delete el.dataset.animKind;
        el.style.transitionDuration = '';
        el.style.transitionDelay = '';
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, config.kind, config.target, config.speed, config.repeat, ...deps]);
}

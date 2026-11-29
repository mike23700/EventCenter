import type { Json } from '../types/database';
import type { AmbientKind, TemplateDef } from './templates';

/**
 * Réglages COMMUNS à tous les modèles (rangés dans weddings.theme). Le
 * modèle choisi décide du rendu (couleurs, polices, décor, animation par
 * défaut) ; ces réglages permettent de l'activer, le changer ou le couper.
 */

export type IntroMode = 'envelope' | 'media' | 'video' | 'simple';

export interface IntroConfig {
  enabled: boolean;
  mode: IntroMode;
  kicker: string;     // petite ligne au-dessus (« Invitation au mariage de »)
  title: string;      // vide = noms du couple
  subtitle: string;   // vide = date + lieu
  button: string;     // texte du bouton
  media: string;      // image / GIF animé / vidéo (chemin d'upload)
  mediaType: 'image' | 'video' | '';
  monogram: string;
  color: string;      // couleur de l'enveloppe dessinée
  tagline: string;
}

/**
 * Décors (Thème → Décors) : images envoyées par l'admin et rangées dans une
 * bibliothèque, puis posées emplacement par emplacement, séparément sur la
 * page de garde et sur le site :
 *   - 4 coins (tl, tr, bl, br) et 4 milieux de bord (tc, bc, ml, mr), chacun
 *     dans un cadre carré fixe, image ajustée sans déformation ;
 *   - 2 bandeaux pleine largeur (top, bottom).
 * Chaque emplacement a sa propre image, sa rotation (quart de tour) et ses
 * retournements. Sur le site, le haut et les côtés vont sur le premier bloc
 * (couverture), le bas sur le dernier bloc (pied de page).
 */
export type DecorSlot = 'tl' | 'tc' | 'tr' | 'ml' | 'mr' | 'bl' | 'bc' | 'br' | 'top' | 'bottom';
export type DecorZone = 'intro' | 'site';
export type CornerRotation = 0 | 90 | 180 | 270;

export interface DecorItem {
  src: string;              // chemin de l'image (bibliothèque)
  rotate: CornerRotation;   // rotation, sens horaire
  flipX: boolean;           // miroir horizontal
  flipY: boolean;           // retournement vertical
}

export type DecorSlots = Partial<Record<DecorSlot, DecorItem>>;

export interface CornersConfig {
  library: string[];        // images envoyées
  intro: DecorSlots;        // page de garde
  site: DecorSlots;         // site (couverture + pied de page)
  size: 'sm' | 'md' | 'lg'; // taille des cadres (coins et bords)
  bannerHeight: 'sm' | 'md' | 'lg'; // hauteur des bandeaux pleine largeur
  opacity: number;          // 30 à 100 (%)
}

export const DECOR_SLOTS: DecorSlot[] = ['tl', 'tc', 'tr', 'ml', 'mr', 'bl', 'bc', 'br', 'top', 'bottom'];
export const TOP_SLOTS: DecorSlot[] = ['top', 'tl', 'tc', 'tr', 'ml', 'mr'];
export const BOTTOM_SLOTS: DecorSlot[] = ['bottom', 'bl', 'bc', 'br'];

export const DECOR_SLOT_LABELS: Record<DecorSlot, string> = {
  tl: 'Coin haut gauche',
  tc: 'Milieu du haut',
  tr: 'Coin haut droit',
  ml: 'Milieu du bord gauche',
  mr: 'Milieu du bord droit',
  bl: 'Coin bas gauche',
  bc: 'Milieu du bas',
  br: 'Coin bas droit',
  top: 'Bandeau du haut (pleine largeur)',
  bottom: 'Bandeau du bas (pleine largeur)',
};

/**
 * Orientation proposée en posant une image sur un emplacement : l'image est
 * dessinée pour le coin haut-gauche, on la retourne pour qu'elle pointe vers
 * son coin ou son bord (droite = miroir, bas = retournée).
 */
export function defaultDecorItem(slot: DecorSlot, src: string): DecorItem {
  return {
    src,
    rotate: 0,
    flipX: slot === 'tr' || slot === 'br' || slot === 'mr',
    flipY: slot === 'bl' || slot === 'br' || slot === 'bc' || slot === 'bottom',
  };
}

export const DEFAULT_CORNERS: CornersConfig = { library: [], intro: {}, site: {}, size: 'md', bannerHeight: 'sm', opacity: 100 };

const readRotation = (v: unknown): CornerRotation => (v === 90 || v === 180 || v === 270 ? v : 0);

function readSlots(v: unknown): DecorSlots {
  const o = rec(v);
  const out: DecorSlots = {};
  for (const slot of DECOR_SLOTS) {
    const it = rec(o[slot]);
    if (typeof it.src !== 'string' || !it.src) continue;
    out[slot] = { src: it.src, rotate: readRotation(it.rotate), flipX: it.flipX === true, flipY: it.flipY === true };
  }
  return out;
}

/**
 * Lecture des décors. Les anciens réglages (une seule image, cases « en haut /
 * en bas » par zone, miroir) sont convertis en emplacements équivalents.
 */
export function readCorners(v: unknown): CornersConfig {
  const c = rec(v);
  const op = typeof c.opacity === 'number' ? c.opacity : 100;
  const size = c.size === 'sm' || c.size === 'lg' ? c.size : 'md';
  const opacity = Math.max(30, Math.min(100, Math.round(op)));
  const bannerHeight = c.bannerHeight === 'md' || c.bannerHeight === 'lg' ? c.bannerHeight : 'sm';
  if (Array.isArray(c.library) || 'site' in c && typeof c.site === 'object') {
    const library = Array.isArray(c.library) ? c.library.filter((x): x is string => typeof x === 'string' && !!x) : [];
    const intro = readSlots(c.intro);
    const site = readSlots(c.site);
    // Toute image posée figure dans la bibliothèque.
    for (const it of [...Object.values(intro), ...Object.values(site)]) if (it && !library.includes(it.src)) library.push(it.src);
    return { library, intro, site, size, bannerHeight, opacity };
  }

  // --- Anciens réglages ---
  const img = s(c, 'top');
  if (!img) return { ...DEFAULT_CORNERS, size, bannerHeight, opacity };
  const rotate = readRotation(c.rotateTop);
  const b = (k: string, dflt: boolean) => (typeof c[k] === 'boolean' ? (c[k] as boolean) : dflt);
  const legacy = 'showTop' in c || 'intro' in c || 'cover' in c;
  const old = (k: string) => b(k, true);
  const introTop = b('introTop', false);
  const introBottom = b('introBottom', legacy ? old('intro') && old('showBottom') : true);
  const siteTop = b('siteTop', legacy ? old('cover') && old('showTop') : true);
  const siteBottom = b('siteBottom', false);
  const mirror = b('mirror', true);
  const zone = (top: boolean, bottom: boolean): DecorSlots => {
    const out: DecorSlots = {};
    const put = (slot: DecorSlot) => (out[slot] = { ...defaultDecorItem(slot, img), rotate });
    if (top) { put('tl'); if (mirror) put('tr'); }
    if (bottom) { put('bl'); if (mirror) put('br'); }
    return out;
  };
  return { library: [img], intro: zone(introTop, introBottom), site: zone(siteTop, siteBottom), size, bannerHeight, opacity };
}

/**
 * Emplacements réellement affichés à un endroit donné :
 *   - intro  : la page de garde (tous ses emplacements) ;
 *   - cover  : le premier bloc du site (haut et côtés) ;
 *   - footer : le dernier bloc du site, le pied de page (bas).
 */
export function decorAt(c: CornersConfig, where: 'intro' | 'cover' | 'footer'): DecorSlots {
  const zone = where === 'intro' ? c.intro : c.site;
  const keep = where === 'intro' ? DECOR_SLOTS : where === 'cover' ? TOP_SLOTS : BOTTOM_SLOTS;
  const out: DecorSlots = {};
  for (const slot of keep) if (zone[slot]) out[slot] = zone[slot];
  return out;
}

/** Position visée par l'image dans son cadre, en fractions (0 = gauche/haut, 1 = droite/bas). */
const SLOT_ANCHOR: Record<DecorSlot, [number, number]> = {
  tl: [0, 0], tc: [0.5, 0], tr: [1, 0],
  ml: [0, 0.5], mr: [1, 0.5],
  bl: [0, 1], bc: [0.5, 1], br: [1, 1],
  top: [0.5, 0], bottom: [0.5, 1],
};

/**
 * Style de l'image d'un emplacement : rotation, puis miroir / retournement.
 * L'image reste calée contre son coin ou son bord : on calcule le point du
 * cadre qui, une fois l'image tournée et retournée, atterrit au bon endroit.
 */
export function decorImageStyle(slot: DecorSlot, item: DecorItem): { objectPosition: string; transform?: string } {
  const [x, y] = SLOT_ANCHOR[slot];
  const sx = item.flipX ? -1 : 1;
  const sy = item.flipY ? -1 : 1;
  // Transformation CSS « scale(sx, sy) rotate(θ) » : on applique l'inverse au point visé.
  const u = sx * (x - 0.5);
  const v = sy * (y - 0.5);
  const rad = (item.rotate * Math.PI) / 180;
  const cos = Math.round(Math.cos(rad));
  const sin = Math.round(Math.sin(rad));
  const px = cos * u + sin * v + 0.5;
  const py = -sin * u + cos * v + 0.5;
  const parts: string[] = [];
  if (sx !== 1 || sy !== 1) parts.push(`scale(${sx}, ${sy})`);
  if (item.rotate) parts.push(`rotate(${item.rotate}deg)`);
  return {
    objectPosition: `${px * 100}% ${py * 100}%`,
    transform: parts.length ? parts.join(' ') : undefined,
  };
}

export interface SiteOptions {
  ambient: AmbientKind;
  ambientColors: string[];
  corners: CornersConfig;
  stickyHeader: boolean;
  intro: IntroConfig;
  inviteMessage: string;
}

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
const s = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'string' ? (o[k] as string) : '');

export const AMBIENT_CHOICES: { id: string; label: string }[] = [
  { id: 'auto', label: 'Selon le modèle' },
  { id: 'none', label: 'Aucune' },
  { id: 'petals', label: 'Pétales' },
  { id: 'roses', label: 'Roses' },
  { id: 'hearts', label: 'Petits cœurs' },
  { id: 'gold', label: 'Paillettes dorées' },
  { id: 'butterflies', label: 'Papillons' },
];

const DEFAULT_COLORS: Record<string, string[]> = {
  petals: ['#E8B7B0', '#D99A92', '#F2D3CD', '#C98C84'],
  roses: ['#B8452C', '#D0613F', '#E9A07F', '#8E2F1D'],
  hearts: ['#E58FA3', '#D9667F', '#F3B7C4'],
  gold: ['#D4AF37', '#E6C56A', '#F4E3A1'],
  butterflies: ['#2E8B6E', '#E2733A', '#D9A53F', '#F2EDE2', '#C24E2A'],
};

export function siteOptions(theme: Json, tpl: TemplateDef): SiteOptions {
  const t = rec(theme);
  const ambientRaw = s(t, 'ambient') || 'auto';
  const ambient: AmbientKind = ambientRaw === 'auto'
    ? tpl.ambient?.kind ?? 'none'
    : (['petals', 'roses', 'hearts', 'gold', 'butterflies', 'none'].includes(ambientRaw) ? ambientRaw as AmbientKind : 'none');
  const ambientColors = ambientRaw === 'auto' && tpl.ambient ? tpl.ambient.colors : DEFAULT_COLORS[ambient] ?? [];


  // Page de garde : nouveau réglage `intro`, ou reprise de l'ancienne enveloppe.
  const i = rec(t['intro']);
  const hasIntro = Object.keys(i).length > 0;
  const mode = (['envelope', 'media', 'video', 'simple'].includes(s(i, 'mode')) ? s(i, 'mode') : 'envelope') as IntroMode;
  const intro: IntroConfig = {
    enabled: hasIntro ? i.enabled === true : t['envelopeEnabled'] === true,
    mode,
    kicker: s(i, 'kicker'),
    title: s(i, 'title'),
    subtitle: s(i, 'subtitle'),
    button: s(i, 'button'),
    media: s(i, 'media'),
    mediaType: (s(i, 'mediaType') === 'video' ? 'video' : s(i, 'mediaType') === 'image' ? 'image' : '') as IntroConfig['mediaType'],
    monogram: s(i, 'monogram') || s(t, 'envelopeMonogram'),
    color: s(i, 'color') || s(t, 'envelopeColor'),
    tagline: s(i, 'tagline') || s(t, 'envelopeTagline'),
  };

  return {
    ambient,
    ambientColors,
    corners: readCorners(t['corners']),
    stickyHeader: t['stickyHeader'] === true,
    intro,
    inviteMessage: s(t, 'inviteMessage'),
  };
}

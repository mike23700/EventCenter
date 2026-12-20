/**
 * Numéros de téléphone des invités, du Cameroun ET de l'étranger.
 * MÊME LOGIQUE côté serveur : server/src/phone.ts (garder les deux identiques).
 *
 * Format enregistré :
 *  - Cameroun : 9 chiffres, sans indicatif (« 677123456 ») — comme avant ;
 *  - autre pays : « + » suivi de l'indicatif et du numéro (« +33612345678 »).
 *
 * Accepté à la saisie / à l'import (espaces, points, tirets, parenthèses ignorés) :
 *  - 9 chiffres                      → Cameroun (« 6 77 12 34 56 ») ;
 *  - +… ou 00… (8 à 15 chiffres)     → international (« +33 6 12 34 56 78 », « 0033 6… ») ;
 *  - 237 + 9 chiffres                → Cameroun (« 237677123456 ») ;
 *  - 10 à 15 chiffres sans 0 initial → international dont le « + » a été perdu
 *                                       (Excel : « 33612345678 ») ;
 *  - 0… (format national, ex. « 06 12 34 56 78 ») → seulement avec un indicatif
 *    par défaut (import Excel) ; sinon on demande l'indicatif.
 */

export const PHONE_HINT = 'Cameroun : 9 chiffres (6…). Autre pays : avec l’indicatif, ex. +33 6 12 34 56 78';

export type PhoneResult = { phone: string; error: null } | { phone: null; error: string };

/** Indicatifs proposés pour les numéros sans indicatif (import Excel). */
export const DEFAULT_COUNTRY_CODES: { code: string; label: string }[] = [
  { code: '237', label: 'Cameroun (+237)' },
  { code: '33', label: 'France (+33)' },
  { code: '32', label: 'Belgique (+32)' },
  { code: '41', label: 'Suisse (+41)' },
  { code: '1', label: 'Canada / États-Unis (+1)' },
  { code: '44', label: 'Royaume-Uni (+44)' },
  { code: '49', label: 'Allemagne (+49)' },
  { code: '39', label: 'Italie (+39)' },
  { code: '34', label: 'Espagne (+34)' },
  { code: '352', label: 'Luxembourg (+352)' },
  { code: '225', label: "Côte d'Ivoire (+225)" },
  { code: '241', label: 'Gabon (+241)' },
];

function international(digits: string): PhoneResult {
  if (digits.startsWith('237') && digits.length === 12) return { phone: digits.slice(3), error: null };
  if (digits.length < 8 || digits.length > 15) return { phone: null, error: 'Numéro international invalide (8 à 15 chiffres après l’indicatif).' };
  return { phone: `+${digits}`, error: null };
}

/**
 * Numéro au format enregistré, ou message d'erreur. Vide → phone '' (pas de numéro).
 * `defaultCountry` (ex. '33') : indicatif appliqué aux numéros nationaux commençant par 0.
 */
export function normalizePhone(raw: string | number | null | undefined, defaultCountry?: string): PhoneResult {
  const s = String(raw ?? '').trim();
  if (!s) return { phone: '', error: null };
  if (/[^\d\s+().\-/]/.test(s)) return { phone: null, error: 'Caractères non valides dans le numéro.' };
  const plus = s.startsWith('+');
  const digits = s.replace(/\D/g, '');
  if (plus) return international(digits);
  if (digits.startsWith('00')) return international(digits.slice(2));
  if (digits.length === 9 && !digits.startsWith('0')) return { phone: digits, error: null };
  if (digits.startsWith('0')) {
    const national = digits.replace(/^0+/, '');
    // Un numéro camerounais ne commence jamais par 0 : sans autre indicatif choisi,
    // on ne devine pas le pays (« 06… » peut être français, belge…).
    if (defaultCountry && defaultCountry !== '237') return international(defaultCountry + national);
    return { phone: null, error: 'Ajoutez l’indicatif du pays (ex. +33 6 12 34 56 78).' };
  }
  if (digits.length >= 10 && digits.length <= 15) return international(digits);
  return { phone: null, error: 'Numéro invalide. ' + PHONE_HINT + '.' };
}

/** Les 9 derniers chiffres : clé de comparaison (« Retrouver mon pass », doublons). */
export function phoneKey(phone: string | null | undefined): string {
  const d = String(phone ?? '').replace(/\D/g, '');
  return d.length > 9 ? d.slice(-9) : d;
}

/** Affichage lisible : « 677 12 34 56 », « +33 6 12 34 56 78 », sinon le numéro tel quel (« +15145550199 »). */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  if (/^\d{9}$/.test(phone)) return `${phone.slice(0, 3)} ${phone.slice(3, 5)} ${phone.slice(5, 7)} ${phone.slice(7)}`;
  if (/^\+33\d{9}$/.test(phone)) return `+33 ${phone[3]} ${phone.slice(4).match(/.{2}/g)!.join(' ')}`;
  return phone;
}

/** Saisie en cours : on garde chiffres, « + », espaces et séparateurs (22 caractères max). */
export function cleanPhoneInput(v: string): string {
  return v.replace(/[^\d\s+().\-/]/g, '').slice(0, 22);
}

/** Numéro saisi valable (non vide). */
export function isValidPhone(v: string): boolean {
  const r = normalizePhone(v);
  return r.error === null && !!r.phone;
}

/** Message d'erreur d'une saisie non vide (null si correcte ou vide). */
export function phoneError(v: string): string | null {
  if (!v.trim()) return null;
  return normalizePhone(v).error;
}

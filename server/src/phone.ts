/**
 * Numéros de téléphone (Cameroun et étranger) — MÊME LOGIQUE que le site :
 * src/lib/phone.ts (voir ce fichier pour les règles). Garder les deux identiques.
 * Format enregistré : 9 chiffres (Cameroun) ou « +<indicatif><numéro> ».
 */

export const PHONE_HINT = 'Cameroun : 9 chiffres (6…). Autre pays : avec l’indicatif, ex. +33 6 12 34 56 78';

export type PhoneResult = { phone: string; error: null } | { phone: null; error: string };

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

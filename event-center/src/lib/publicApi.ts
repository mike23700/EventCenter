/**
 * Client de l'API publique des invités (/api/public, voir
 * server/src/routes/public.ts). Le site public ne lit plus jamais la table
 * `guests` directement : il ne reçoit qu'UN invité, sur preuve (jeton
 * personnel, ou nom + téléphone).
 */

export interface PublicGuest {
  id: string;
  name: string;
  phone: string | null;
  plus_ones: number;
  invited_events: string[];
  qr_token: string;
  category?: string | null;
  short_code?: string | null;
}

/** Lien de partage par étape ouvert par le visiteur (/i/<code> → ?l=<code>). */
export interface PublicShareLink {
  code: string;
  /** Étapes visibles ; vide = tout le programme. */
  event_ids: string[];
}

export interface RsvpGauge {
  total: { reserved: number; quota: number | null; pct: number | null };
  categories: { id: string; label: string; reserved: number; quota: number | null; pct: number | null }[];
}

export interface RsvpConfig {
  askCategory: boolean;
  categories: { id: string; label: string; full: boolean }[];
  allFull: boolean;
  gauge: RsvpGauge | null;
}

export interface PublicPass {
  persons: number;
  tables: string[];
  ref: string;
}

export class PublicApiError extends Error {
  status: number;
  /** Serveur indisponible ou réseau coupé (et non une réponse de l'application). */
  busy: boolean;
  constructor(message: string, status: number, busy = false) {
    super(message);
    this.status = status;
    this.busy = busy;
  }
}

/** Réponses de l'hébergeur quand l'application ne répond pas (redémarrage, trop de visiteurs à la fois). */
const BUSY_STATUSES = [502, 503, 504];
const BUSY_MESSAGE = 'Le site est momentanément surchargé ou en cours de redémarrage. Réessayez dans quelques secondes.';
/** Pauses avant les nouveaux essais (en ms). */
// ≈ 15 s au total : une relance de l'application par o2switch (Passenger) prend souvent
// plusieurs secondes ; l'action aboutit alors simplement un peu plus tard.
const RETRY_DELAYS = [1500, 4000, 9000];

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Appel à l'API publique. Si l'hébergeur répond « indisponible » (502 / 503 /
 * 504 : l'application ne l'a pas reçu) ou si le réseau coupe, on réessaie
 * automatiquement trois fois (≈ 15 s) ; sinon on renvoie l'erreur de l'application.
 * Une erreur « indisponible » porte `busy = true` (à ne pas confondre avec
 * une vraie réponse comme « lien inconnu »).
 */
async function post<T>(path: string, body: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`/api/public${path}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      if (attempt < RETRY_DELAYS.length) {
        await wait(RETRY_DELAYS[attempt]);
        continue;
      }
      throw new PublicApiError('Connexion impossible. Vérifiez votre connexion Internet puis réessayez.', 0, true);
    }
    if (BUSY_STATUSES.includes(res.status)) {
      if (attempt < RETRY_DELAYS.length) {
        await wait(RETRY_DELAYS[attempt]);
        continue;
      }
      throw new PublicApiError(BUSY_MESSAGE, res.status, true);
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = json?.error?.message ?? json?.error ?? `Erreur ${res.status}`;
      throw new PublicApiError(typeof msg === 'string' ? msg : `Erreur ${res.status}`, res.status);
    }
    return json.data as T;
  }
}

/** Étapes d'un lien de partage (null si le code est inconnu). */
export function resolveShareLink(weddingId: string, code: string): Promise<PublicShareLink | null> {
  return post('/link/resolve', { weddingId, code });
}

/** Invité correspondant à un jeton personnel ou à un code court (null si inconnu). */
export function resolveGuest(weddingId: string, token: string): Promise<PublicGuest | null> {
  return post('/guest/resolve', { weddingId, token });
}

/** « Retrouver mon pass » : nom + téléphone obligatoires. */
export function lookupGuest(weddingId: string, name: string, phone: string): Promise<PublicGuest> {
  return post('/guest/lookup', { weddingId, name, phone });
}

export function registerGuest(
  weddingId: string,
  payload: { name: string; phone: string; invitedEvents: string[]; category?: string; linkCode?: string },
): Promise<PublicGuest> {
  return post('/guest/register', { weddingId, ...payload });
}

export function fetchPass(weddingId: string, token: string): Promise<PublicPass> {
  return post('/guest/pass', { weddingId, token });
}

export function saveResponses(
  weddingId: string,
  token: string,
  answers: { question_key: string; answer: unknown }[],
): Promise<{ ok: true }> {
  return post('/guest/responses', { weddingId, token, answers });
}

/** Catégories proposées à la réservation et jauge des places (si activée). */
export function fetchRsvpConfig(weddingId: string): Promise<RsvpConfig> {
  return post('/rsvp-config', { weddingId });
}

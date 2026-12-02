import { randomUUID } from 'crypto';
import { Router } from 'express';
import { pool } from '../db';
import { HttpError } from '../httpError';
import { weddingIsAccessible } from '../policies';
import { rateLimit } from '../security';
import { GUEST_CODE_RE, LINK_CODE_RE, newGuestCode } from '../shortCode';
import { eventWording } from '../eventWording';
import { normalizePhone, phoneKey, PHONE_HINT } from '../phone';

/**
 * API publique des invités (site /w/:slug), en remplacement de l'accès
 * anonyme générique à la table `guests` — qui exposait toute la liste des
 * invités d'un mariage (noms, téléphones, jetons QR).
 *
 * Règle : un visiteur n'obtient jamais qu'UN invité, et seulement s'il
 * apporte une preuve :
 *  - son jeton personnel (lien `?i=` ou QR) ou son code court (lien /i/<code>) ;
 *  - ou son nom ET son téléphone (« Retrouver mon pass ») ;
 *  - ou il vient de s'inscrire lui-même.
 * Toutes les routes vérifient que le mariage est accessible publiquement
 * (actif, dans sa période d'accès).
 */

const router = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUEST_COLS = 'id, name, phone, plus_ones, invited_events, qr_token, category, short_code';

// Recherches nom + téléphone : bornées pour empêcher de deviner des numéros.
const lookupLimit = rateLimit({ name: 'guest-lookup', windowMs: 15 * 60 * 1000, max: 20, message: 'Trop de recherches. Réessayez dans 15 minutes.' });
const registerLimit = rateLimit({ name: 'guest-register', windowMs: 60 * 60 * 1000, max: 15, message: "Trop d'inscriptions depuis cet appareil. Réessayez plus tard." });
const tokenLimit = rateLimit({ name: 'guest-token', windowMs: 5 * 60 * 1000, max: 120 });
const responsesLimit = rateLimit({ name: 'guest-responses', windowMs: 10 * 60 * 1000, max: 30 });

/** « les mariés », « la famille »… selon le type d'événement (messages d'erreur publics). */
async function hostsOf(weddingId: string): Promise<string> {
  const { rows } = await pool.query('select event_type from weddings where id = $1', [weddingId]);
  return eventWording(rows[0]?.event_type).hosts;
}

function uuidOrThrow(v: unknown, label: string): string {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new HttpError(400, `${label} invalide.`);
  return v;
}

/**
 * Numéro saisi par un visiteur (Cameroun ou étranger, voir phone.ts) :
 * `stored` = format enregistré, `key` = 9 derniers chiffres (comparaison,
 * compatible avec les numéros déjà enregistrés).
 */
function visitorPhone(v: unknown): { stored: string; key: string } {
  const r = normalizePhone(typeof v === 'string' || typeof v === 'number' ? v : '');
  if (r.error !== null || !r.phone) throw new HttpError(400, r.error ?? `Indiquez votre numéro. ${PHONE_HINT}.`);
  return { stored: r.phone, key: phoneKey(r.phone) };
}


interface RsvpCategory {
  id: string;
  label: string;
  quota: number | null;
}

interface RsvpConfig {
  askCategory: boolean;
  showGauge: boolean;
  categories: RsvpCategory[];
  totalQuota: number | null;
}

/** Réglages de réservation, lus dans la section RSVP du mariage (définis par l'admin). */
async function rsvpConfig(weddingId: string): Promise<RsvpConfig> {
  const { rows } = await pool.query(
    `select content from sections where wedding_id = $1 and type = 'rsvp' and enabled = true order by position limit 1`,
    [weddingId],
  );
  const c = (rows[0]?.content ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : typeof v === 'string' && Number(v) > 0 ? Math.floor(Number(v)) : null);
  const categories: RsvpCategory[] = Array.isArray(c.categories)
    ? (c.categories as Record<string, unknown>[])
        .filter((x) => x && typeof x.id === 'string' && typeof x.label === 'string' && String(x.label).trim())
        .map((x) => ({ id: String(x.id), label: String(x.label).trim(), quota: num(x.quota) }))
    : [];
  return {
    askCategory: c.ask_category === true && categories.length > 0,
    showGauge: c.show_gauge === true,
    categories,
    totalQuota: num(c.total_quota),
  };
}

/** Places réservées (1 + accompagnants) : au total et par catégorie. */
async function reservedPlaces(db: { query: typeof pool.query }, weddingId: string) {
  const { rows } = await db.query(
    `select category, coalesce(sum(1 + greatest(plus_ones, 0)), 0)::int as places
       from guests where wedding_id = $1 group by category`,
    [weddingId],
  );
  const byCat = new Map<string | null, number>();
  let total = 0;
  for (const r of rows as { category: string | null; places: number }[]) {
    byCat.set(r.category, r.places);
    total += r.places;
  }
  return { total, byCat };
}

const pct = (n: number, q: number | null) => (q ? Math.min(100, Math.round((n / q) * 100)) : null);

async function assertAccessible(weddingId: string): Promise<void> {
  if (!(await weddingIsAccessible(weddingId))) throw new HttpError(404, "Cet événement n'est pas disponible.");
}

/** Invité par jeton personnel (uuid du QR) ou par code court du lien /i/<code>. */
async function guestByToken(weddingId: string, token: string) {
  const byUuid = UUID_RE.test(token);
  if (!byUuid && !GUEST_CODE_RE.test(token)) return null;
  const { rows } = await pool.query(
    `select ${GUEST_COLS} from guests where wedding_id = $1 and ${byUuid ? 'qr_token = $2::uuid' : 'short_code = $2'}`,
    [weddingId, token],
  );
  return rows[0] ?? null;
}

/**
 * Étapes d'un lien de partage (ex. Dot + Mairie) : uniquement des étapes
 * existantes de CE mariage. `null` si le code est inconnu ; tableau vide =
 * tout le programme.
 */
async function shareLinkEvents(weddingId: string, code: unknown): Promise<string[] | null> {
  if (typeof code !== 'string' || !LINK_CODE_RE.test(code)) return null;
  const { rows } = await pool.query(
    `select coalesce(array(
        select e.id from wedding_events e
         where e.wedding_id = l.wedding_id and e.id = any(l.event_ids)
         order by e.position
      ), '{}'::uuid[]) as event_ids
       from share_links l
      where l.wedding_id = $1 and l.code = $2`,
    [weddingId, code],
  );
  return rows[0] ? (rows[0].event_ids as string[]) : null;
}

// ---------------------------------------------------------------------
// POST /api/public/guest/resolve { weddingId, token } — lien personnel / invité mémorisé
// ---------------------------------------------------------------------
router.post('/guest/resolve', tokenLimit, async (req, res, next) => {
  try {
    const weddingId = uuidOrThrow(req.body?.weddingId, 'Événement');
    const token = typeof req.body?.token === 'string' && (UUID_RE.test(req.body.token) || GUEST_CODE_RE.test(req.body.token))
      ? req.body.token
      : null;
    await assertAccessible(weddingId);
    const guest = token ? await guestByToken(weddingId, token) : null;
    res.json({ data: guest, error: null });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// POST /api/public/link/resolve { weddingId, code } — lien de partage par étape
// ---------------------------------------------------------------------
router.post('/link/resolve', tokenLimit, async (req, res, next) => {
  try {
    const weddingId = uuidOrThrow(req.body?.weddingId, 'Événement');
    await assertAccessible(weddingId);
    const events = await shareLinkEvents(weddingId, req.body?.code);
    // Ni le nom interne du lien ni son message ne sont exposés : seulement les étapes.
    res.json({ data: events === null ? null : { code: req.body.code as string, event_ids: events }, error: null });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// POST /api/public/guest/lookup { weddingId, name, phone } — « Retrouver mon pass »
// ---------------------------------------------------------------------
router.post('/guest/lookup', lookupLimit, async (req, res, next) => {
  try {
    const weddingId = uuidOrThrow(req.body?.weddingId, 'Événement');
    const name = String(req.body?.name ?? '').trim();
    if (name.length < 2 || name.length > 80) throw new HttpError(400, 'Indiquez votre nom.');
    const phone = visitorPhone(req.body?.phone);
    await assertAccessible(weddingId);

    const pattern = `%${name.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const { rows } = await pool.query(
      `select ${GUEST_COLS} from guests
        where wedding_id = $1
          and name ilike $2
          and right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 9) = $3
        order by created_at
        limit 2`,
      [weddingId, pattern, phone.key],
    );
    if (rows.length === 0) {
      res.status(404).json({
        data: null,
        error: { message: `Aucune invitation ne correspond à ce nom et ce numéro. Vérifiez l'orthographe et le téléphone utilisé, ou contactez ${await hostsOf(weddingId)}.` },
      });
      return;
    }
    if (rows.length > 1) {
      res.status(409).json({ data: null, error: { message: 'Plusieurs invitations correspondent : indiquez votre nom complet.' } });
      return;
    }
    res.json({ data: rows[0], error: null });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// POST /api/public/guest/register { weddingId, name, phone, invitedEvents, category, linkCode }
// ---------------------------------------------------------------------
router.post('/guest/register', registerLimit, async (req, res, next) => {
  try {
    const weddingId = uuidOrThrow(req.body?.weddingId, 'Événement');
    const name = String(req.body?.name ?? '').trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 80) throw new HttpError(400, 'Indiquez votre nom (2 à 80 caractères).');
    const phone = visitorPhone(req.body?.phone);
    await assertAccessible(weddingId);
    const cfg = await rsvpConfig(weddingId);

    // Catégorie (Famille, Amis, Collègues…) : obligatoire si l'admin l'a activée.
    const rawCat = typeof req.body?.category === 'string' ? req.body.category : '';
    const category = cfg.categories.find((c) => c.id === rawCat) ?? null;
    if (cfg.askCategory && !category) throw new HttpError(400, 'Choisissez votre catégorie.');

    // Étapes choisies : uniquement des étapes principales de CE mariage.
    const requested: string[] = Array.isArray(req.body?.invitedEvents)
      ? req.body.invitedEvents.filter((x: unknown): x is string => typeof x === 'string' && UUID_RE.test(x))
      : [];
    let invitedEvents: string[] = [];
    if (requested.length > 0) {
      const { rows } = await pool.query(
        'select id from wedding_events where wedding_id = $1 and parent_id is null and id = any($2::uuid[])',
        [weddingId, requested],
      );
      invitedEvents = rows.map((r: { id: string }) => r.id);
    }
    // Arrivé par un lien de partage par étape : il n'est convié qu'aux étapes
    // de ce lien, quoi que le formulaire envoie.
    const linkEvents = await shareLinkEvents(weddingId, req.body?.linkCode);
    if (linkEvents && linkEvents.length > 0) {
      const allowed = new Set(linkEvents);
      const kept = invitedEvents.filter((id) => allowed.has(id));
      invitedEvents = kept.length > 0 ? kept : linkEvents;
    }

    const client = await pool.connect();
    try {
      await client.query('begin');
      // Verrou par mariage : deux réservations simultanées ne peuvent pas
      // dépasser un quota (la vérification et l'insertion sont atomiques).
      await client.query('select pg_advisory_xact_lock(hashtext($1))', [weddingId]);

      const { rows: dup } = await client.query(
        `select 1 from guests where wedding_id = $1 and right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 9) = $2 limit 1`,
        [weddingId, phone.key],
      );
      if (dup.length > 0) {
        await client.query('rollback');
        res.status(409).json({ data: null, error: { message: 'Ce numéro est déjà inscrit. Utilisez « Déjà inscrit(e) ? Retrouver mon pass ».' } });
        return;
      }

      const places = await reservedPlaces(client, weddingId);
      if (cfg.totalQuota && places.total + 1 > cfg.totalQuota) {
        await client.query('rollback');
        res.status(409).json({ data: null, error: { message: `Toutes les places sont réservées. Contactez ${await hostsOf(weddingId)}.` } });
        return;
      }
      if (category?.quota && (places.byCat.get(category.id) ?? 0) + 1 > category.quota) {
        await client.query('rollback');
        res.status(409).json({ data: null, error: { message: `Les places de la catégorie « ${category.label} » sont complètes.` } });
        return;
      }

      const { rows } = await client.query(
        `insert into guests (id, wedding_id, name, phone, plus_ones, invited_events, qr_token, category, short_code)
         values ($1, $2, $3, $4, 0, $5::uuid[], $6, $7, $8)
         returning ${GUEST_COLS}`,
        [randomUUID(), weddingId, name, phone.stored, invitedEvents, randomUUID(), category?.id ?? null, newGuestCode()],
      );
      await client.query('commit');
      res.json({ data: rows[0], error: null });
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// POST /api/public/rsvp-config { weddingId } — catégories proposées + jauge
// ---------------------------------------------------------------------
router.post('/rsvp-config', tokenLimit, async (req, res, next) => {
  try {
    const weddingId = uuidOrThrow(req.body?.weddingId, 'Événement');
    await assertAccessible(weddingId);
    const cfg = await rsvpConfig(weddingId);
    const places = await reservedPlaces(pool, weddingId);
    const full = (c: RsvpCategory) => !!c.quota && (places.byCat.get(c.id) ?? 0) >= c.quota;
    res.json({
      data: {
        askCategory: cfg.askCategory,
        categories: cfg.categories.map((c) => ({ id: c.id, label: c.label, full: full(c) })),
        allFull: !!cfg.totalQuota && places.total >= cfg.totalQuota,
        // Jauge publique (seulement si l'admin l'a activée).
        gauge: cfg.showGauge
          ? {
              total: { reserved: places.total, quota: cfg.totalQuota, pct: pct(places.total, cfg.totalQuota) },
              categories: cfg.categories.map((c) => {
                const n = places.byCat.get(c.id) ?? 0;
                return { id: c.id, label: c.label, reserved: n, quota: c.quota, pct: pct(n, c.quota) };
              }),
            }
          : null,
      },
      error: null,
    });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// POST /api/public/guest/pass { weddingId, token } — places, table(s), référence
// ---------------------------------------------------------------------
router.post('/guest/pass', tokenLimit, async (req, res, next) => {
  try {
    const weddingId = uuidOrThrow(req.body?.weddingId, 'Événement');
    const token = uuidOrThrow(req.body?.token, 'Jeton');
    await assertAccessible(weddingId);
    const guest = await guestByToken(weddingId, token);
    if (!guest) throw new HttpError(404, 'Invitation introuvable.');
    const { rows: tables } = await pool.query(
      `select distinct tp.name, tp.position
         from table_assignments ta join tables_plan tp on tp.id = ta.table_id
        where ta.guest_id = $1 and tp.wedding_id = $2
        order by tp.position`,
      [guest.id, weddingId],
    );
    res.json({
      data: {
        persons: 1 + Math.max(0, Number(guest.plus_ones) || 0),
        tables: tables.map((t: { name: string }) => t.name),
        ref: String(guest.qr_token).replace(/-/g, '').slice(0, 8).toUpperCase(),
      },
      error: null,
    });
  } catch (e) {
    next(e);
  }
});

// ---------------------------------------------------------------------
// POST /api/public/guest/responses { weddingId, token, answers: [{ question_key, answer }] }
// ---------------------------------------------------------------------
router.post('/guest/responses', responsesLimit, async (req, res, next) => {
  try {
    const weddingId = uuidOrThrow(req.body?.weddingId, 'Événement');
    const token = uuidOrThrow(req.body?.token, 'Jeton');
    await assertAccessible(weddingId);
    const guest = await guestByToken(weddingId, token);
    if (!guest) throw new HttpError(404, 'Invitation introuvable.');

    const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
    if (answers.length === 0 || answers.length > 100) throw new HttpError(400, 'Réponses invalides.');

    // Les questions doivent appartenir à une partie mixte de CE mariage.
    const { rows: secs } = await pool.query(
      `select id from sections where wedding_id = $1 and type = 'mixed'`,
      [weddingId],
    );
    const sectionIds = new Set(secs.map((s: { id: string }) => s.id));

    const client = await pool.connect();
    try {
      await client.query('begin');
      for (const a of answers) {
        const key = typeof a?.question_key === 'string' ? a.question_key : '';
        const [sectionId] = key.split(':');
        if (!key || key.length > 200 || !sectionIds.has(sectionId)) throw new HttpError(400, 'Question inconnue.');
        const answer = a?.answer;
        const ok = typeof answer === 'string'
          || (Array.isArray(answer) && answer.every((v: unknown) => typeof v === 'string'));
        const json = JSON.stringify(answer ?? '');
        if (!ok || json.length > 4000) throw new HttpError(400, 'Réponse invalide.');
        await client.query(
          `insert into guest_responses (id, guest_id, question_key, answer)
           values ($1, $2, $3, $4)
           on conflict (guest_id, question_key) do update set answer = excluded.answer`,
          [randomUUID(), guest.id, key, json],
        );
      }
      await client.query('commit');
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally {
      client.release();
    }
    res.json({ data: { ok: true }, error: null });
  } catch (e) {
    next(e);
  }
});

export default router;

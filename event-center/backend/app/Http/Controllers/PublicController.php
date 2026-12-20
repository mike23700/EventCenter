<?php

namespace App\Http\Controllers;

use App\Support\EventWording;
use App\Support\HttpError;
use App\Support\Json;
use App\Support\Pg;
use App\Support\Phone;
use App\Support\Policies;
use App\Support\RateLimit;
use App\Support\ShortCode;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * API publique des invités (site /w/:slug) — portage de server/src/routes/public.ts.
 *
 * Un visiteur n'obtient jamais qu'UN invité, et seulement sur preuve :
 * jeton personnel (lien ?i= / QR) ou code court, nom + téléphone
 * (« Retrouver mon pass »), ou inscription qu'il vient de faire.
 * Toutes les routes vérifient que l'événement est accessible publiquement.
 */
class PublicController extends Controller
{
    private const GUEST_COLS = 'id, name, phone, plus_ones, invited_events, qr_token, category, short_code';

    // Limites de débit (par IP) — mêmes valeurs que l'API Node.
    private function tokenLimit(Request $r): void
    {
        RateLimit::enforce($r, 'guest-token', 5 * 60, 120);
    }

    // ------------------------------------------------------------------
    // POST /api/public/guest/resolve { weddingId, token }
    // ------------------------------------------------------------------
    public function resolveGuest(Request $request): JsonResponse
    {
        $this->tokenLimit($request);
        $body = Json::body($request);
        $weddingId = $this->uuidOrThrow(Json::field($body, 'weddingId'), 'Événement');
        $raw = Json::field($body, 'token');
        $token = ShortCode::isUuid($raw) || ShortCode::isGuest($raw) ? $raw : null;
        $this->assertAccessible($weddingId);

        return Json::ok($token ? $this->guestByToken($weddingId, $token) : null);
    }

    // ------------------------------------------------------------------
    // POST /api/public/link/resolve { weddingId, code }
    // ------------------------------------------------------------------
    public function resolveLink(Request $request): JsonResponse
    {
        $this->tokenLimit($request);
        $body = Json::body($request);
        $weddingId = $this->uuidOrThrow(Json::field($body, 'weddingId'), 'Événement');
        $this->assertAccessible($weddingId);
        $code = Json::field($body, 'code');
        $events = $this->shareLinkEvents($weddingId, $code);

        // Ni le nom interne du lien ni son message : seulement les étapes.
        return Json::ok($events === null ? null : ['code' => $code, 'event_ids' => $events]);
    }

    // ------------------------------------------------------------------
    // POST /api/public/guest/lookup { weddingId, name, phone } — « Retrouver mon pass »
    // ------------------------------------------------------------------
    public function lookupGuest(Request $request): JsonResponse
    {
        RateLimit::enforce($request, 'guest-lookup', 15 * 60, 20, 'Trop de recherches. Réessayez dans 15 minutes.');
        $body = Json::body($request);
        $weddingId = $this->uuidOrThrow(Json::field($body, 'weddingId'), 'Événement');
        $name = trim((string) (Json::field($body, 'name') ?? ''));
        if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
            throw new HttpError(400, 'Indiquez votre nom.');
        }
        $phone = $this->visitorPhone(Json::field($body, 'phone'));
        $this->assertAccessible($weddingId);

        $pattern = '%'.preg_replace('/[\\\\%_]/', '\\\\$0', $name).'%';
        $rows = Pg::select(
            'select '.self::GUEST_COLS." from guests
              where wedding_id = ?
                and name ilike ?
                and right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 9) = ?
              order by created_at
              limit 2",
            [$weddingId, $pattern, $phone['key']],
        );
        if (count($rows) === 0) {
            return Json::error(
                "Aucune invitation ne correspond à ce nom et ce numéro. Vérifiez l'orthographe et le téléphone utilisé, ou contactez ".$this->hostsOf($weddingId).'.',
                404,
            );
        }
        if (count($rows) > 1) {
            return Json::error('Plusieurs invitations correspondent : indiquez votre nom complet.', 409);
        }

        return Json::ok($rows[0]);
    }

    // ------------------------------------------------------------------
    // POST /api/public/guest/register { weddingId, name, phone, invitedEvents, category, linkCode }
    // ------------------------------------------------------------------
    public function registerGuest(Request $request): JsonResponse
    {
        RateLimit::enforce($request, 'guest-register', 60 * 60, 15, "Trop d'inscriptions depuis cet appareil. Réessayez plus tard.");
        $body = Json::body($request);
        $weddingId = $this->uuidOrThrow(Json::field($body, 'weddingId'), 'Événement');
        $name = preg_replace('/\s+/u', ' ', trim((string) (Json::field($body, 'name') ?? '')));
        if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
            throw new HttpError(400, 'Indiquez votre nom (2 à 80 caractères).');
        }
        $phone = $this->visitorPhone(Json::field($body, 'phone'));
        $this->assertAccessible($weddingId);
        $cfg = $this->rsvpConfig($weddingId);

        // Catégorie (Famille, Amis…) : obligatoire si l'admin l'a activée.
        $rawCat = Json::field($body, 'category');
        $category = null;
        foreach ($cfg['categories'] as $c) {
            if (is_string($rawCat) && $c['id'] === $rawCat) {
                $category = $c;
            }
        }
        if ($cfg['askCategory'] && ! $category) {
            throw new HttpError(400, 'Choisissez votre catégorie.');
        }

        // Étapes choisies : uniquement des étapes principales de CE mariage.
        $requested = array_values(array_filter(
            is_array(Json::field($body, 'invitedEvents')) ? Json::field($body, 'invitedEvents') : [],
            static fn ($x) => ShortCode::isUuid($x),
        ));
        $invited = [];
        if ($requested) {
            $invited = array_column(Pg::select(
                'select id from wedding_events where wedding_id = ? and parent_id is null and id = any(?::uuid[])',
                [$weddingId, $requested],
            ), 'id');
        }
        // Arrivé par un lien par étape : uniquement les étapes de ce lien.
        $linkEvents = $this->shareLinkEvents($weddingId, Json::field($body, 'linkCode'));
        if ($linkEvents) {
            $kept = array_values(array_intersect($invited, $linkEvents));
            $invited = $kept ?: $linkEvents;
        }

        $result = Pg::transaction(function () use ($weddingId, $phone, $cfg, $category, $name, $invited) {
            // Verrou par mariage : vérification des quotas + insertion atomiques.
            Pg::first('select pg_advisory_xact_lock(hashtext(?)) as l', [$weddingId]);

            $dup = Pg::first(
                "select 1 as ok from guests where wedding_id = ? and right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 9) = ? limit 1",
                [$weddingId, $phone['key']],
            );
            if ($dup) {
                return Json::error('Ce numéro est déjà inscrit. Utilisez « Déjà inscrit(e) ? Retrouver mon pass ».', 409);
            }
            $places = $this->reservedPlaces($weddingId);
            if ($cfg['totalQuota'] && $places['total'] + 1 > $cfg['totalQuota']) {
                return Json::error('Toutes les places sont réservées. Contactez '.$this->hostsOf($weddingId).'.', 409);
            }
            if ($category && $category['quota'] && ($places['byCat'][$category['id']] ?? 0) + 1 > $category['quota']) {
                return Json::error("Les places de la catégorie « {$category['label']} » sont complètes.", 409);
            }

            $row = Pg::first(
                'insert into guests (id, wedding_id, name, phone, plus_ones, invited_events, qr_token, category, short_code)
                 values (?, ?, ?, ?, 0, ?::uuid[], ?, ?, ?)
                 returning '.self::GUEST_COLS,
                [Pg::uuid(), $weddingId, $name, $phone['stored'], $invited, Pg::uuid(), $category['id'] ?? null, ShortCode::guest()],
            );

            return Json::ok($row);
        });

        return $result;
    }

    // ------------------------------------------------------------------
    // POST /api/public/rsvp-config { weddingId } — catégories + jauge
    // ------------------------------------------------------------------
    public function rsvpConfigRoute(Request $request): JsonResponse
    {
        $this->tokenLimit($request);
        $weddingId = $this->uuidOrThrow(Json::field(Json::body($request), 'weddingId'), 'Événement');
        $this->assertAccessible($weddingId);
        $cfg = $this->rsvpConfig($weddingId);
        $places = $this->reservedPlaces($weddingId);
        $full = static fn (array $c) => $c['quota'] && ($places['byCat'][$c['id']] ?? 0) >= $c['quota'];
        $pct = static fn (int $n, ?int $q) => $q ? min(100, (int) round($n / $q * 100)) : null;

        return Json::ok([
            'askCategory' => $cfg['askCategory'],
            'categories' => array_map(static fn ($c) => ['id' => $c['id'], 'label' => $c['label'], 'full' => (bool) $full($c)], $cfg['categories']),
            'allFull' => (bool) $cfg['totalQuota'] && $places['total'] >= $cfg['totalQuota'],
            'gauge' => $cfg['showGauge']
                ? [
                    'total' => ['reserved' => $places['total'], 'quota' => $cfg['totalQuota'], 'pct' => $pct($places['total'], $cfg['totalQuota'])],
                    'categories' => array_map(static function ($c) use ($places, $pct) {
                        $n = $places['byCat'][$c['id']] ?? 0;

                        return ['id' => $c['id'], 'label' => $c['label'], 'reserved' => $n, 'quota' => $c['quota'], 'pct' => $pct($n, $c['quota'])];
                    }, $cfg['categories']),
                ]
                : null,
        ]);
    }

    // ------------------------------------------------------------------
    // POST /api/public/guest/pass { weddingId, token } — places, table(s), référence
    // ------------------------------------------------------------------
    public function guestPass(Request $request): JsonResponse
    {
        $this->tokenLimit($request);
        $body = Json::body($request);
        $weddingId = $this->uuidOrThrow(Json::field($body, 'weddingId'), 'Événement');
        $token = $this->uuidOrThrow(Json::field($body, 'token'), 'Jeton');
        $this->assertAccessible($weddingId);
        $guest = $this->guestByToken($weddingId, $token);
        if (! $guest) {
            throw new HttpError(404, 'Invitation introuvable.');
        }
        $tables = Pg::select(
            'select distinct tp.name, tp.position
               from table_assignments ta join tables_plan tp on tp.id = ta.table_id
              where ta.guest_id = ? and tp.wedding_id = ?
              order by tp.position',
            [$guest['id'], $weddingId],
        );

        return Json::ok([
            'persons' => 1 + max(0, (int) $guest['plus_ones']),
            'tables' => array_column($tables, 'name'),
            'ref' => strtoupper(substr(str_replace('-', '', (string) $guest['qr_token']), 0, 8)),
        ]);
    }

    // ------------------------------------------------------------------
    // POST /api/public/guest/responses { weddingId, token, answers: [{ question_key, answer }] }
    // ------------------------------------------------------------------
    public function guestResponses(Request $request): JsonResponse
    {
        RateLimit::enforce($request, 'guest-responses', 10 * 60, 30);
        $body = Json::body($request);
        $weddingId = $this->uuidOrThrow(Json::field($body, 'weddingId'), 'Événement');
        $token = $this->uuidOrThrow(Json::field($body, 'token'), 'Jeton');
        $this->assertAccessible($weddingId);
        $guest = $this->guestByToken($weddingId, $token);
        if (! $guest) {
            throw new HttpError(404, 'Invitation introuvable.');
        }
        $answers = Json::field($body, 'answers');
        $answers = is_array($answers) ? $answers : [];
        if (count($answers) === 0 || count($answers) > 100) {
            throw new HttpError(400, 'Réponses invalides.');
        }

        // Les questions doivent appartenir à une partie mixte de CE mariage.
        $sectionIds = array_column(Pg::select("select id from sections where wedding_id = ? and type = 'mixed'", [$weddingId]), 'id');

        Pg::transaction(function () use ($answers, $sectionIds, $guest) {
            foreach ($answers as $a) {
                $key = is_object($a) && is_string($a->question_key ?? null) ? $a->question_key : '';
                $sectionId = explode(':', $key)[0];
                if ($key === '' || strlen($key) > 200 || ! in_array($sectionId, $sectionIds, true)) {
                    throw new HttpError(400, 'Question inconnue.');
                }
                $answer = is_object($a) && property_exists($a, 'answer') ? $a->answer : null;
                $ok = is_string($answer) || (is_array($answer) && count(array_filter($answer, 'is_string')) === count($answer));
                $json = Json::encode($answer ?? '');
                if (! $ok || strlen($json) > 4000) {
                    throw new HttpError(400, 'Réponse invalide.');
                }
                Pg::statement(
                    'insert into guest_responses (id, guest_id, question_key, answer)
                     values (?, ?, ?, ?)
                     on conflict (guest_id, question_key) do update set answer = excluded.answer',
                    [Pg::uuid(), $guest['id'], $key, new \App\Support\PgJson($json)],
                );
            }
        });

        return Json::ok(['ok' => true]);
    }

    // ==================================================================
    // Outils
    // ==================================================================

    private function uuidOrThrow(mixed $v, string $label): string
    {
        if (! ShortCode::isUuid($v)) {
            throw new HttpError(400, "{$label} invalide.");
        }

        return $v;
    }

    private function assertAccessible(string $weddingId): void
    {
        if (! Policies::weddingIsAccessible($weddingId)) {
            throw new HttpError(404, "Cet événement n'est pas disponible.");
        }
    }

    /** « les mariés », « la famille »… selon le type d'événement. */
    private function hostsOf(string $weddingId): string
    {
        $row = Pg::first('select event_type from weddings where id = ?', [$weddingId]);

        return EventWording::of($row['event_type'] ?? null)['hosts'];
    }

    /** @return array{stored: string, key: string} */
    private function visitorPhone(mixed $v): array
    {
        $r = Phone::normalize(is_string($v) || is_int($v) || is_float($v) ? (string) $v : '');
        if ($r['error'] !== null || ! $r['phone']) {
            throw new HttpError(400, $r['error'] ?? 'Indiquez votre numéro. '.Phone::HINT.'.');
        }

        return ['stored' => $r['phone'], 'key' => Phone::key($r['phone'])];
    }

    /** Invité par jeton personnel (uuid du QR) ou par code court. */
    private function guestByToken(string $weddingId, string $token): ?array
    {
        $byUuid = ShortCode::isUuid($token);
        if (! $byUuid && ! ShortCode::isGuest($token)) {
            return null;
        }

        return Pg::first(
            'select '.self::GUEST_COLS.' from guests where wedding_id = ? and '.($byUuid ? 'qr_token = ?::uuid' : 'short_code = ?'),
            [$weddingId, $token],
        );
    }

    /** Étapes d'un lien de partage ; null si code inconnu ; [] = tout le programme. */
    private function shareLinkEvents(string $weddingId, mixed $code): ?array
    {
        if (! ShortCode::isLink($code)) {
            return null;
        }
        $row = Pg::first(
            "select coalesce(array(
                select e.id from wedding_events e
                 where e.wedding_id = l.wedding_id and e.id = any(l.event_ids)
                 order by e.position
              ), '{}'::uuid[]) as event_ids
               from share_links l
              where l.wedding_id = ? and l.code = ?",
            [$weddingId, $code],
        );

        return $row ? $row['event_ids'] : null;
    }

    /** Réglages de réservation (section RSVP). */
    private function rsvpConfig(string $weddingId): array
    {
        $row = Pg::first(
            "select content from sections where wedding_id = ? and type = 'rsvp' and enabled = true order by position limit 1",
            [$weddingId],
        );
        $c = is_object($row['content'] ?? null) ? $row['content'] : new \stdClass;
        $num = static function ($v): ?int {
            if ((is_int($v) || is_float($v)) && $v > 0) {
                return (int) floor($v);
            }
            if (is_string($v) && is_numeric($v) && (float) $v > 0) {
                return (int) floor((float) $v);
            }

            return null;
        };
        $categories = [];
        foreach (is_array($c->categories ?? null) ? $c->categories : [] as $x) {
            if (is_object($x) && is_string($x->id ?? null) && is_string($x->label ?? null) && trim($x->label) !== '') {
                $categories[] = ['id' => $x->id, 'label' => trim($x->label), 'quota' => $num($x->quota ?? null)];
            }
        }

        return [
            'askCategory' => ($c->ask_category ?? null) === true && count($categories) > 0,
            'showGauge' => ($c->show_gauge ?? null) === true,
            'categories' => $categories,
            'totalQuota' => $num($c->total_quota ?? null),
        ];
    }

    /** Places réservées (1 + accompagnants) : au total et par catégorie. */
    private function reservedPlaces(string $weddingId): array
    {
        $rows = Pg::select(
            'select category, coalesce(sum(1 + greatest(plus_ones, 0)), 0)::int as places
               from guests where wedding_id = ? group by category',
            [$weddingId],
        );
        $byCat = [];
        $total = 0;
        foreach ($rows as $r) {
            if ($r['category'] !== null) {
                $byCat[$r['category']] = $r['places'];
            }
            $total += $r['places'];
        }

        return ['total' => $total, 'byCat' => $byCat];
    }
}

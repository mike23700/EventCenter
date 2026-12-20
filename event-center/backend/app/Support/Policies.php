<?php

namespace App\Support;

/**
 * Modèle d'autorisation — portage fidèle de server/src/policies.ts.
 * Trois rôles :
 *  - super_admin : accès total ;
 *  - client (propriétaire) : accès à SES événements (weddings.owner_user_id) ;
 *  - anonyme : lecture/écriture limitées, seulement sur un événement
 *    « accessible » (actif, dans sa période d'accès ; expiration automatique
 *    14 jours après la dernière étape si access_end n'est pas fixé).
 * `users` et `sessions` ne passent JAMAIS par l'API générique.
 */
final class Policies
{
    /**
     * Mémo des vérifications répétées pendant UNE requête (ex. import de
     * 1 000 invités : un seul contrôle « propriétaire » au lieu de 1 000).
     * Vidé à chaque requête (middleware AttachUser) : jamais de droit périmé.
     *
     * @var array<string, bool>
     */
    private static array $memo = [];

    public static function flushMemo(): void
    {
        self::$memo = [];
    }

    private static function remember(string $key, callable $fn): bool
    {
        return self::$memo[$key] ??= (bool) $fn();
    }

    public const ACCESSIBLE_WEDDINGS_SQL = <<<'SQL'
        select w.id
        from weddings w
        where w.is_active = true
          and (w.access_start is null or w.access_start <= now())
          and (
            (w.access_end is not null and w.access_end >= now())
            or (
              w.access_end is null
              and (
                not exists (
                  select 1 from wedding_events e
                  where e.wedding_id = w.id and e.date is not null
                )
                or now() <= (
                  select max(e.date) from wedding_events e
                  where e.wedding_id = w.id
                ) + interval '14 days'
              )
            )
          )
        SQL;

    /**
     * Définition des tables exposées par /api/db/:table.
     * Clés : columns, jsonColumns, anonRead (false | [columns, extraWhere?]),
     * anonInsert (false | [columns, force, maxTextLength]), ownerWrite,
     * immutable, sameWeddingRefs, sameWeddingArrayRefs, location.
     */
    public const TABLES = [
        'weddings' => [
            'columns' => [
                'id', 'slug', 'name', 'secondary_name', 'event_type', 'template', 'theme',
                'logo', 'cover_image', 'contact_phone', 'access_start', 'access_end',
                'is_active', 'owner_user_id', 'client_email', 'splash_media_url',
                'splash_media_type', 'audio_url', 'created_at', 'updated_at',
            ],
            'jsonColumns' => ['theme'],
            // Jamais l'email du client ni l'identifiant de son compte côté public.
            'anonRead' => [
                'columns' => [
                    'id', 'slug', 'name', 'secondary_name', 'event_type', 'template', 'theme',
                    'logo', 'cover_image', 'contact_phone', 'access_start', 'access_end',
                    'is_active', 'splash_media_url', 'splash_media_type', 'audio_url',
                ],
            ],
            'anonInsert' => false,
            // Activation, période d'accès, propriétaire, thème : réservés au super-admin.
            'ownerWrite' => false,
            'immutable' => ['id'],
            'sameWeddingRefs' => [],
            'location' => ['kind' => 'direct', 'weddingIdColumn' => 'id'],
        ],
        'wedding_events' => [
            'columns' => [
                'id', 'wedding_id', 'parent_id', 'name', 'description', 'date',
                'location_title', 'location_address', 'location_image', 'location_maps_url',
                'time_label', 'position', 'created_at',
            ],
            'jsonColumns' => [],
            'anonRead' => [
                'columns' => [
                    'id', 'wedding_id', 'parent_id', 'name', 'description', 'date',
                    'location_title', 'location_address', 'location_image', 'location_maps_url', 'time_label', 'position',
                ],
            ],
            'anonInsert' => false,
            'ownerWrite' => false,
            'immutable' => ['id', 'wedding_id'],
            'sameWeddingRefs' => [['column' => 'parent_id', 'table' => 'wedding_events']],
            'location' => ['kind' => 'direct', 'weddingIdColumn' => 'wedding_id'],
        ],
        'sections' => [
            'columns' => ['id', 'wedding_id', 'type', 'enabled', 'position', 'title', 'content', 'created_at'],
            'jsonColumns' => ['content'],
            'anonRead' => [
                'columns' => ['id', 'wedding_id', 'type', 'enabled', 'position', 'title', 'content'],
                'extraWhere' => 'enabled = true',
            ],
            'anonInsert' => false,
            'ownerWrite' => false,
            'immutable' => ['id', 'wedding_id'],
            'sameWeddingRefs' => [],
            'location' => ['kind' => 'direct', 'weddingIdColumn' => 'wedding_id'],
        ],
        'guests' => [
            'columns' => [
                'id', 'wedding_id', 'name', 'phone', 'plus_ones', 'invited_events',
                'response', 'qr_token', 'checked_in_at', 'checked_in_by', 'category', 'short_code', 'created_at',
            ],
            'jsonColumns' => ['response'],
            // Aucun accès anonyme : le site public passe par /api/public.
            'anonRead' => false,
            'anonInsert' => false,
            'ownerWrite' => true,
            'immutable' => ['id', 'wedding_id', 'qr_token', 'short_code'],
            'sameWeddingRefs' => [],
            'location' => ['kind' => 'direct', 'weddingIdColumn' => 'wedding_id'],
        ],
        'attendance' => [
            'columns' => ['id', 'guest_id', 'event_id', 'status', 'actual_plus_ones', 'updated_at'],
            'jsonColumns' => [],
            'anonRead' => false,
            'anonInsert' => false,
            'ownerWrite' => true,
            'immutable' => ['id', 'guest_id'],
            'sameWeddingRefs' => [['column' => 'event_id', 'table' => 'wedding_events']],
            'location' => ['kind' => 'indirect', 'via' => ['table' => 'guests', 'fk' => 'guest_id']],
        ],
        'guest_responses' => [
            'columns' => ['id', 'guest_id', 'question_key', 'answer', 'created_at'],
            'jsonColumns' => ['answer'],
            'anonRead' => false,
            'anonInsert' => false,
            'ownerWrite' => true,
            'immutable' => ['id', 'guest_id'],
            'sameWeddingRefs' => [],
            'location' => ['kind' => 'indirect', 'via' => ['table' => 'guests', 'fk' => 'guest_id']],
        ],
        'tables_plan' => [
            'columns' => ['id', 'wedding_id', 'event_id', 'name', 'capacity', 'position', 'created_at'],
            'jsonColumns' => [],
            'anonRead' => false,
            'anonInsert' => false,
            'ownerWrite' => true,
            'immutable' => ['id', 'wedding_id'],
            'sameWeddingRefs' => [['column' => 'event_id', 'table' => 'wedding_events']],
            'location' => ['kind' => 'direct', 'weddingIdColumn' => 'wedding_id'],
        ],
        'table_assignments' => [
            'columns' => ['id', 'table_id', 'guest_id', 'created_at'],
            'jsonColumns' => [],
            'anonRead' => false,
            'anonInsert' => false,
            'ownerWrite' => true,
            'immutable' => ['id', 'table_id'],
            'sameWeddingRefs' => [['column' => 'guest_id', 'table' => 'guests']],
            'location' => ['kind' => 'indirect', 'via' => ['table' => 'tables_plan', 'fk' => 'table_id']],
        ],
        'media' => [
            'columns' => ['id', 'wedding_id', 'type', 'storage_path', 'url', 'uploaded_by', 'status', 'created_at'],
            'jsonColumns' => [],
            'anonRead' => [
                'columns' => ['id', 'wedding_id', 'type', 'storage_path', 'url', 'status', 'created_at'],
                'extraWhere' => "status = 'published'",
            ],
            // Dépôt d'une photo/vidéo par un invité : toujours « en attente ».
            'anonInsert' => [
                'columns' => ['wedding_id', 'type', 'storage_path'],
                'force' => ['status' => 'pending', 'uploaded_by' => 'invite', 'url' => null],
                'maxTextLength' => 400,
            ],
            'ownerWrite' => true,
            'immutable' => ['id', 'wedding_id'],
            'sameWeddingRefs' => [],
            'location' => ['kind' => 'direct', 'weddingIdColumn' => 'wedding_id'],
        ],
        'testimonials' => [
            'columns' => ['id', 'wedding_id', 'guest_id', 'author', 'content', 'status', 'created_at'],
            'jsonColumns' => [],
            'anonRead' => [
                'columns' => ['id', 'wedding_id', 'author', 'content', 'status', 'created_at'],
                'extraWhere' => "status = 'published'",
            ],
            // Message du livre d'or : toujours « en attente » de modération.
            'anonInsert' => [
                'columns' => ['wedding_id', 'author', 'content'],
                'force' => ['status' => 'pending', 'guest_id' => null],
                'maxTextLength' => 3000,
            ],
            'ownerWrite' => true,
            'immutable' => ['id', 'wedding_id'],
            'sameWeddingRefs' => [['column' => 'guest_id', 'table' => 'guests']],
            'location' => ['kind' => 'direct', 'weddingIdColumn' => 'wedding_id'],
        ],
        // Liens de partage « par étape » : jamais lus directement par le public
        // (le site passe par /api/public/link/resolve).
        'share_links' => [
            'columns' => ['id', 'wedding_id', 'code', 'label', 'event_ids', 'message', 'created_at'],
            'jsonColumns' => [],
            'anonRead' => false,
            'anonInsert' => false,
            'ownerWrite' => true,
            'immutable' => ['id', 'wedding_id', 'code'],
            'sameWeddingRefs' => [],
            'sameWeddingArrayRefs' => [['column' => 'event_ids', 'table' => 'wedding_events']],
            'location' => ['kind' => 'direct', 'weddingIdColumn' => 'wedding_id'],
        ],
    ];

    public static function isKnownTable(string $name): bool
    {
        return array_key_exists($name, self::TABLES);
    }

    /**
     * Fragment SQL à ajouter en « AND (...) » pour restreindre aux lignes que
     * l'utilisateur peut voir/modifier. sql null = aucune restriction (super-admin).
     *
     * @return array{sql: ?string, params: list<mixed>}
     */
    public static function scopeClause(string $table, ?array $user): array
    {
        if (($user['role'] ?? null) === 'super_admin') {
            return ['sql' => null, 'params' => []];
        }
        $def = self::TABLES[$table];
        $owned = $user ? 'select id from weddings where owner_user_id = ?' : self::ACCESSIBLE_WEDDINGS_SQL;
        $params = $user ? [$user['id']] : [];

        if ($def['location']['kind'] === 'direct') {
            return ['sql' => $def['location']['weddingIdColumn']." in ({$owned})", 'params' => $params];
        }
        $parent = $def['location']['via']['table'];
        $fk = $def['location']['via']['fk'];

        return [
            'sql' => "exists (select 1 from {$parent} p where p.id = {$fk} and p.wedding_id in ({$owned}))",
            'params' => $params,
        ];
    }

    /** wedding_id concerné par une ligne (insert) ou une ligne existante (update). */
    public static function weddingIdOfRow(string $table, array $row): ?string
    {
        $def = self::TABLES[$table];
        if ($def['location']['kind'] === 'direct') {
            $v = $row[$def['location']['weddingIdColumn']] ?? null;

            return is_string($v) ? $v : null;
        }
        $parent = $def['location']['via']['table'];
        $fk = $def['location']['via']['fk'];
        $value = $row[$fk] ?? null;
        if (! is_string($value) || ! ShortCode::isUuid($value)) {
            return null;
        }
        $r = Pg::first("select wedding_id from {$parent} where id = ?", [$value]);

        return $r['wedding_id'] ?? null;
    }

    public static function isOwnerOfWedding(string $userId, string $weddingId): bool
    {
        if (! ShortCode::isUuid($weddingId)) {
            return false;
        }

        return self::remember("owner:{$userId}:{$weddingId}", static fn () => Pg::first(
            'select 1 as ok from weddings where id = ? and owner_user_id = ?',
            [$weddingId, $userId],
        ) !== null);
    }

    public static function weddingIsAccessible(string $weddingId): bool
    {
        if (! ShortCode::isUuid($weddingId)) {
            return false;
        }

        return self::remember("accessible:{$weddingId}", static fn () => Pg::first(
            'select 1 as ok from ('.self::ACCESSIBLE_WEDDINGS_SQL.') accessible where id = ?',
            [$weddingId],
        ) !== null);
    }

    /** Autorisation d'écriture (insert) sur une ligne rattachée à $weddingId. */
    public static function canWriteWedding(?array $user, string $weddingId, bool $anonAllowed): bool
    {
        if (($user['role'] ?? null) === 'super_admin') {
            return true;
        }
        if ($user) {
            return self::isOwnerOfWedding($user['id'], $weddingId);
        }
        if (! $anonAllowed) {
            return false;
        }

        return self::weddingIsAccessible($weddingId);
    }

    /** Une ligne référencée (ex. event_id) appartient-elle au même événement ? */
    public static function refBelongsToWedding(string $table, mixed $id, string $weddingId): bool
    {
        if ($id === null) {
            return true;
        }
        if (! is_string($id) || ! ShortCode::isUuid($id)) {
            return false;
        }

        return self::remember("ref:{$table}:{$id}:{$weddingId}", static fn () => Pg::first(
            "select 1 as ok from {$table} where id = ? and wedding_id = ?",
            [$id, $weddingId],
        ) !== null);
    }

    /** Tous les identifiants d'un tableau appartiennent-ils à l'événement ? */
    public static function refsBelongToWedding(string $table, mixed $ids, string $weddingId): bool
    {
        if ($ids === null) {
            return true;
        }
        if (! is_array($ids) || count($ids) > 200) {
            return false;
        }
        foreach ($ids as $x) {
            if (! is_string($x)) {
                return false;
            }
        }
        if (count($ids) === 0) {
            return true;
        }
        $unique = array_values(array_unique($ids));
        $r = Pg::first(
            "select count(*)::int as n from {$table} where wedding_id = ? and id::text = any(?::text[])",
            [$weddingId, $unique],
        );

        return ($r['n'] ?? -1) === count($unique);
    }

    public static function weddingSlug(string $weddingId): ?string
    {
        if (! ShortCode::isUuid($weddingId)) {
            return null;
        }

        return Pg::first('select slug from weddings where id = ?', [$weddingId])['slug'] ?? null;
    }

    /** @return list<string> */
    public static function ownedSlugs(string $userId): array
    {
        return array_column(Pg::select('select slug from weddings where owner_user_id = ?', [$userId]), 'slug');
    }
}

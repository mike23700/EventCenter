<?php

namespace App\Http\Controllers;

use App\Support\HttpError;
use App\Support\Json;
use App\Support\MediaFiles;
use App\Support\Pg;
use App\Support\PgJson;
use App\Support\Policies;
use App\Support\QueryString;
use App\Support\RateLimit;
use App\Support\SessionAuth;
use App\Support\ShortCode;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * API générique /api/db/:table — portage de server/src/routes/db.ts.
 * Même contrat que le client src/lib/db.ts (imitation de supabase-js) :
 *   GET    ?select=a,b&eq.col=v&in.col=a,b&is.col=null&not.col=is.null&ilike.col=%x%&order=col.desc&limit=n&count=exact
 *   POST   corps = ligne ou tableau de lignes ; ?on_conflict=col1,col2 (upsert)
 *   PATCH  corps = colonnes à modifier ; filtres obligatoires
 *   DELETE filtres obligatoires
 * Réponse : { data, error: null[, count] }.
 */
class DbController extends Controller
{
    /** Livre d'or : longueur maximale d'un message déposé depuis le site. */
    private const TESTIMONIAL_MAX_WORDS = 150;

    // ------------------------------------------------------------------
    // GET /api/db/{table}
    // ------------------------------------------------------------------
    public function select(Request $request, string $table): JsonResponse
    {
        $t = $this->table($table);
        $def = Policies::TABLES[$t];
        $user = SessionAuth::current($request);
        $query = QueryString::parse($request);

        if (! $user && ! $def['anonRead']) {
            throw new HttpError(403, 'Accès refusé.');
        }
        $allowed = $this->readableColumns($def, $user);

        [$whereSql, $params] = $this->buildWhere($this->parseFilters($query, $allowed));
        $parts = $whereSql !== '' ? [$whereSql] : [];

        $scope = Policies::scopeClause($t, $user);
        if ($scope['sql'] !== null) {
            $parts[] = $scope['sql'];
            $params = [...$params, ...$scope['params']];
        }
        if (! $user && $def['anonRead'] && ! empty($def['anonRead']['extraWhere'])) {
            $parts[] = $def['anonRead']['extraWhere'];
        }

        $sql = 'select '.$this->selectList($query['select'] ?? null, $allowed)." from {$t}";
        if ($parts) {
            $sql .= ' where '.implode(' and ', $parts);
        }
        if (isset($query['order'])) {
            [$col, $dir] = array_pad(explode('.', $query['order'], 2), 2, 'asc');
            $this->assertColumn($col, $allowed);
            $sql .= " order by {$col} ".($dir === 'desc' ? 'desc' : 'asc');
        }
        // Pagination : ?limit=n&offset=m. Plafonds : 500 lignes pour un visiteur
        // (pas d'aspiration massive), 5 000 par page demandée et 10 000 sans
        // limite pour un compte connecté (filet de sécurité mémoire ; un
        // événement réel en est très loin).
        $maxLimit = $user ? 5000 : 500;
        $reqLimit = isset($query['limit']) && preg_match('/^-?\d+$/', trim($query['limit'])) ? (int) $query['limit'] : null;
        $limit = $reqLimit !== null ? min(max(0, $reqLimit), $maxLimit) : ($user ? 10000 : $maxLimit);
        $sql .= " limit {$limit}";
        $offset = isset($query['offset']) && preg_match('/^\d+$/', trim($query['offset'])) ? min((int) $query['offset'], 1000000) : 0;
        if ($offset > 0) {
            $sql .= " offset {$offset}";
        }

        $rows = Pg::select($sql, $params);

        $count = null;
        if (($query['count'] ?? null) === 'exact') {
            $countSql = "select count(*) as count from {$t}".($parts ? ' where '.implode(' and ', $parts) : '');
            $count = (int) (Pg::first($countSql, $params)['count'] ?? 0);
        }

        return Json::response(['data' => $rows, 'error' => null, 'count' => $count]);
    }

    // ------------------------------------------------------------------
    // POST /api/db/{table} — insert (et upsert via ?on_conflict=)
    // ------------------------------------------------------------------
    public function insert(Request $request, string $table): JsonResponse
    {
        $t = $this->table($table);
        $def = Policies::TABLES[$t];
        $user = SessionAuth::current($request);
        $admin = $this->isSuperAdmin($user);
        $query = QueryString::parse($request);

        if ($t === 'weddings' && ! $admin) {
            throw new HttpError(403, 'Accès refusé.');
        }
        if ($user && ! $admin && ! $def['ownerWrite']) {
            throw new HttpError(403, 'Action réservée à l\'administrateur.');
        }
        if (! $user && ! $def['anonInsert']) {
            throw new HttpError(403, 'Accès refusé.');
        }
        if (! $user && ! RateLimit::hit('anon-write', RateLimit::clientKey($request), 10 * 60, 30)) {
            throw new HttpError(429, 'Trop d\'envois, réessayez dans quelques minutes.');
        }

        $body = Json::body($request);
        $bodyRows = is_array($body) ? $body : [$body];
        if (count($bodyRows) === 0) {
            throw new HttpError(400, 'Aucune donnée.');
        }
        if (! $user && count($bodyRows) > 1) {
            throw new HttpError(400, 'Une seule ligne à la fois.');
        }
        if (count($bodyRows) > 1000) {
            throw new HttpError(400, 'Trop de lignes.');
        }

        $prepared = [];
        foreach ($bodyRows as $raw) {
            $rawRow = $this->objectToRow($raw);
            $source = $user ? $rawRow : $this->prepareAnonRow($t, $def, $rawRow);
            $row = $this->prepareRowForWrite($t, $source);
            $this->assertShareLinkTexts($t, $row);
            // Message ou photo déposé depuis le site par un utilisateur connecté
            // (ex. l'admin qui teste) : même règle que pour un invité.
            if ($user && $t === 'testimonials' && $this->isPending($row) && $this->sectionAutoPublish($row['wedding_id'] ?? null, 'testimonials')) {
                $row['status'] = 'published';
            }
            if ($user && $t === 'media' && (! array_key_exists('uploaded_by', $row) || $row['uploaded_by'] === 'invite')
                && $this->isPending($row) && $this->sectionAutoPublish($row['wedding_id'] ?? null, 'gallery')) {
                $row['status'] = 'published';
            }
            if ($t !== 'weddings') {
                $weddingId = Policies::weddingIdOfRow($t, $row);
                if (! $weddingId) {
                    throw new HttpError(400, 'Impossible de déterminer le mariage concerné.');
                }
                if (! Policies::canWriteWedding($user, $weddingId, (bool) $def['anonInsert'])) {
                    throw new HttpError(403, 'Accès refusé.');
                }
                if (! $admin) {
                    $this->assertRefs($def, $row, $weddingId);
                } else {
                    $this->assertArrayRefs($def, $row, $weddingId);
                }
            }
            $row['id'] = Pg::uuid();
            if ($t === 'guests') {
                $row['qr_token'] = Pg::uuid();
                $row['short_code'] = ShortCode::guest();
                unset($row['checked_in_at'], $row['checked_in_by']);
            }
            // Code court du lien /i/<code> : toujours généré par le serveur.
            if ($t === 'share_links') {
                $row['code'] = ShortCode::link();
            }
            $prepared[] = $row;
        }

        // Upsert : la cible du conflit doit contenir la colonne de rattachement
        // (déjà vérifiée), sinon un conflit pourrait écraser la ligne d'un autre mariage.
        $onConflict = isset($query['on_conflict']) && $query['on_conflict'] !== ''
            ? array_map('trim', explode(',', $query['on_conflict']))
            : null;
        if ($onConflict) {
            if (! $user) {
                throw new HttpError(403, 'Accès refusé.');
            }
            foreach ($onConflict as $c) {
                $this->assertColumn($c, $def['columns']);
            }
            $anchor = $def['location']['kind'] === 'direct' ? $def['location']['weddingIdColumn'] : $def['location']['via']['fk'];
            if (! $admin && ! in_array($anchor, $onConflict, true)) {
                throw new HttpError(400, 'Cible de conflit non autorisée.');
            }
        }

        $readable = $this->readableColumns($def, $user);
        $returning = $this->selectList($query['select'] ?? null, $readable ?: ['id']);

        // Tout ou rien : un import de 500 invités qui échoue à la 300e ligne
        // n'en laisse pas 299 à moitié importés.
        $results = Pg::transaction(fn () => $this->insertRows($t, $def, $prepared, $onConflict, $admin, $returning));

        return Json::ok(count($bodyRows) === 1 ? $results[0] : $results);
    }

    /** @return list<array<string, mixed>|null> */
    private function insertRows(string $t, array $def, array $prepared, ?array $onConflict, bool $admin, string $returning): array
    {
        $results = [];
        foreach ($prepared as $row) {
            $cols = array_keys($row);
            $sql = "insert into {$t} (".implode(', ', $cols).') values ('.implode(', ', array_fill(0, count($cols), '?')).')';
            if ($onConflict) {
                $updates = [];
                foreach ($cols as $c) {
                    if (! in_array($c, $onConflict, true) && $c !== 'id' && ($admin || ! in_array($c, $def['immutable'], true))) {
                        $updates[] = "{$c} = excluded.{$c}";
                    }
                }
                $sql .= $updates
                    ? ' on conflict ('.implode(', ', $onConflict).') do update set '.implode(', ', $updates)
                    : ' on conflict ('.implode(', ', $onConflict).') do nothing';
            }
            $sql .= " returning {$returning}";
            $results[] = Pg::first($sql, array_values($row));
        }

        return $results;
    }

    // ------------------------------------------------------------------
    // PATCH /api/db/{table}?eq.id=…
    // ------------------------------------------------------------------
    public function update(Request $request, string $table): JsonResponse
    {
        $t = $this->table($table);
        $def = Policies::TABLES[$t];
        $user = SessionAuth::current($request);
        $admin = $this->isSuperAdmin($user);
        $query = QueryString::parse($request);

        if (! $user) {
            throw new HttpError(403, 'Accès refusé.');
        }
        if (! $admin && ! $def['ownerWrite']) {
            throw new HttpError(403, 'Action réservée à l\'administrateur.');
        }

        $row = $this->prepareRowForWrite($t, $this->objectToRow(Json::body($request)));
        unset($row['id']);
        // Codes courts : générés par le serveur, jamais modifiables.
        if ($t === 'share_links') {
            unset($row['code']);
        }
        if ($t === 'guests') {
            unset($row['short_code']);
        }
        $this->assertShareLinkTexts($t, $row);
        if (! $admin) {
            foreach ($def['immutable'] as $c) {
                if (array_key_exists($c, $row)) {
                    throw new HttpError(403, "Champ non modifiable : {$c}");
                }
            }
            // Le pointage est toujours attribué au compte qui le fait.
            if ($t === 'guests' && array_key_exists('checked_in_by', $row)) {
                $row['checked_in_by'] = $row['checked_in_by'] === null ? null : $user['id'];
            }
        }
        if (! $row) {
            throw new HttpError(400, 'Aucune donnée à modifier.');
        }

        $filters = $this->parseFilters($query, $def['columns']);
        [$whereSql, $whereParams] = $this->buildWhere($filters);
        if ($whereSql === '') {
            throw new HttpError(400, 'Filtre requis pour une modification.');
        }
        $parts = [$whereSql];
        $params = [...array_values($row), ...$whereParams];
        $scope = Policies::scopeClause($t, $user);
        if ($scope['sql'] !== null) {
            $parts[] = $scope['sql'];
            $params = [...$params, ...$scope['params']];
        }

        // Références modifiées : elles doivent rester dans le mariage de chaque ligne visée.
        $touchesRefs = false;
        foreach ($def['sameWeddingRefs'] as $r) {
            $touchesRefs = $touchesRefs || array_key_exists($r['column'], $row);
        }
        $touchesArrayRefs = false;
        foreach ($def['sameWeddingArrayRefs'] ?? [] as $r) {
            $touchesArrayRefs = $touchesArrayRefs || array_key_exists($r['column'], $row);
        }
        if ((! $admin && $touchesRefs) || $touchesArrayRefs) {
            $targetParts = $scope['sql'] !== null ? [$whereSql, $scope['sql']] : [$whereSql];
            $targets = Pg::select("select * from {$t} where ".implode(' and ', $targetParts), [...$whereParams, ...$scope['params']]);
            foreach ($targets as $target) {
                $weddingId = Policies::weddingIdOfRow($t, $target);
                if (! $weddingId) {
                    continue;
                }
                if (! $admin) {
                    $this->assertRefs($def, $row, $weddingId);
                } else {
                    $this->assertArrayRefs($def, $row, $weddingId);
                }
            }
        }

        $set = implode(', ', array_map(static fn ($c) => "{$c} = ?", array_keys($row)));
        $rows = Pg::select("update {$t} set {$set} where ".implode(' and ', $parts).' returning *', $params);

        return Json::ok($rows);
    }

    // ------------------------------------------------------------------
    // DELETE /api/db/{table}?eq.id=…
    // ------------------------------------------------------------------
    public function delete(Request $request, string $table): JsonResponse
    {
        $t = $this->table($table);
        $def = Policies::TABLES[$t];
        $user = SessionAuth::current($request);
        $query = QueryString::parse($request);

        if (! $user) {
            throw new HttpError(403, 'Accès refusé.');
        }
        if (! $this->isSuperAdmin($user) && (! $def['ownerWrite'] || $t === 'weddings')) {
            throw new HttpError(403, 'Action réservée à l\'administrateur.');
        }

        [$whereSql, $params] = $this->buildWhere($this->parseFilters($query, $def['columns']));
        if ($whereSql === '') {
            throw new HttpError(400, 'Filtre requis pour une suppression.');
        }
        $parts = [$whereSql];
        $scope = Policies::scopeClause($t, $user);
        if ($scope['sql'] !== null) {
            $parts[] = $scope['sql'];
            $params = [...$params, ...$scope['params']];
        }

        $deleted = Pg::select("delete from {$t} where ".implode(' and ', $parts).' returning *', $params);

        // Fichiers sur le disque : une ligne supprimée ne laisse pas ses médias.
        if ($t === 'media') {
            foreach ($deleted as $row) {
                MediaFiles::deleteMediaFile($row['storage_path'] ?? null);
            }
        } elseif ($t === 'weddings') {
            foreach ($deleted as $row) {
                MediaFiles::deleteWeddingFolders($row['slug'] ?? null);
            }
        }

        return Json::ok($deleted);
    }

    // ==================================================================
    // Outils
    // ==================================================================

    private function table(string $name): string
    {
        if (! Policies::isKnownTable($name)) {
            throw new HttpError(404, "Table inconnue: {$name}");
        }

        return $name;
    }

    private function isSuperAdmin(?array $user): bool
    {
        return ($user['role'] ?? null) === 'super_admin';
    }

    /** Colonnes lisibles par l'appelant (les anonymes ne voient qu'un sous-ensemble). */
    private function readableColumns(array $def, ?array $user): array
    {
        if ($user) {
            return $def['columns'];
        }

        return $def['anonRead'] ? $def['anonRead']['columns'] : [];
    }

    private function assertColumn(string $col, array $allowed): void
    {
        if (! in_array($col, $allowed, true)) {
            throw new HttpError(400, "Colonne inconnue: {$col}");
        }
    }

    /** Liste SELECT validée : « * » devient la liste explicite des colonnes autorisées. */
    private function selectList(?string $raw, array $allowed): string
    {
        $raw = is_string($raw) && trim($raw) !== '' ? $raw : '*';
        if ($raw === '*') {
            return implode(', ', $allowed);
        }
        $cols = array_values(array_filter(array_map('trim', explode(',', $raw)), static fn ($c) => $c !== ''));
        foreach ($cols as $c) {
            $this->assertColumn($c, $allowed);
        }

        return implode(', ', $cols);
    }

    /** @return array{eq: list<array{0:string,1:string}>, in: list<array{0:string,1:list<string>}>, notNull: list<string>, isNull: list<string>, ilike: list<array{0:string,1:string}>} */
    private function parseFilters(array $query, array $allowed): array
    {
        $f = ['eq' => [], 'in' => [], 'notNull' => [], 'isNull' => [], 'ilike' => []];
        foreach ($query as $key => $value) {
            if (str_starts_with($key, 'eq.')) {
                $col = substr($key, 3);
                $this->assertColumn($col, $allowed);
                $f['eq'][] = [$col, $value];
            } elseif (str_starts_with($key, 'ilike.')) {
                $col = substr($key, 6);
                $this->assertColumn($col, $allowed);
                $f['ilike'][] = [$col, $value];
            } elseif (str_starts_with($key, 'in.')) {
                $col = substr($key, 3);
                $this->assertColumn($col, $allowed);
                $f['in'][] = [$col, array_values(array_filter(explode(',', $value), static fn ($v) => $v !== ''))];
            } elseif (str_starts_with($key, 'not.')) {
                $col = substr($key, 4);
                $this->assertColumn($col, $allowed);
                if ($value === 'is.null') {
                    $f['notNull'][] = $col;
                }
            } elseif (str_starts_with($key, 'is.')) {
                $col = substr($key, 3);
                $this->assertColumn($col, $allowed);
                if ($value === 'null') {
                    $f['isNull'][] = $col;
                }
            }
        }

        return $f;
    }

    /** @return array{0: string, 1: list<mixed>} */
    private function buildWhere(array $f): array
    {
        $parts = [];
        $params = [];
        foreach ($f['eq'] as [$col, $val]) {
            $parts[] = "{$col} = ?";
            $params[] = $val;
        }
        foreach ($f['in'] as [$col, $vals]) {
            if (! $vals) {
                $parts[] = 'false';

                continue;
            }
            $parts[] = "{$col} = any(?)";
            $params[] = $vals; // lié comme tableau Postgres
        }
        foreach ($f['notNull'] as $col) {
            $parts[] = "{$col} is not null";
        }
        foreach ($f['isNull'] as $col) {
            $parts[] = "{$col} is null";
        }
        foreach ($f['ilike'] as [$col, $val]) {
            $parts[] = "{$col} ilike ?";
            $params[] = $val;
        }

        return [implode(' and ', $parts), $params];
    }

    /** Objet JSON du corps → tableau associatif (premier niveau seulement). */
    private function objectToRow(mixed $raw): array
    {
        if (! is_object($raw)) {
            throw new HttpError(400, 'Données invalides.');
        }

        return get_object_vars($raw);
    }

    /**
     * Colonnes connues uniquement ; jsonb → PgJson (un « {} » reste « {} ») ;
     * les listes (uuid[]) restent des tableaux PHP, liés en tableau Postgres.
     */
    private function prepareRowForWrite(string $t, array $row): array
    {
        $def = Policies::TABLES[$t];
        $out = [];
        foreach ($row as $key => $value) {
            if (! in_array($key, $def['columns'], true)) {
                throw new HttpError(400, "Colonne inconnue: {$key}");
            }
            if ($value !== null && (is_object($value) || is_array($value)) && in_array($key, $def['jsonColumns'], true)) {
                $out[$key] = PgJson::of($value);
            } elseif (is_object($value)) {
                $out[$key] = PgJson::of($value);
            } else {
                $out[$key] = $value;
            }
        }

        return $out;
    }

    /** Ligne envoyée par un visiteur : colonnes autorisées, valeurs forcées, longueurs bornées. */
    private function prepareAnonRow(string $t, array $def, array $raw): array
    {
        $rule = $def['anonInsert'];
        if (! $rule) {
            throw new HttpError(403, 'Accès refusé.');
        }
        $row = [];
        foreach ($raw as $key => $value) {
            if (! in_array($key, $rule['columns'], true)) {
                throw new HttpError(403, "Champ non autorisé : {$key}");
            }
            if (is_string($value) && mb_strlen($value) > $rule['maxTextLength']) {
                throw new HttpError(400, 'Texte trop long.');
            }
            if ($value !== null && (is_object($value) || is_array($value))) {
                throw new HttpError(400, 'Données invalides.');
            }
            $row[$key] = $value;
        }
        $row = array_merge($row, $rule['force']);

        if ($t === 'media') {
            if (($row['type'] ?? null) !== 'image' && ($row['type'] ?? null) !== 'video') {
                throw new HttpError(400, 'Type de média invalide.');
            }
            // Le fichier doit avoir été déposé dans le dossier galerie de CE mariage.
            $weddingId = is_string($row['wedding_id'] ?? null) ? $row['wedding_id'] : '';
            $slug = $weddingId !== '' ? Policies::weddingSlug($weddingId) : null;
            $path = is_string($row['storage_path'] ?? null) ? $row['storage_path'] : '';
            if (! $slug || ! str_starts_with($path, "weddings/{$slug}/galerie-invites/") || str_contains($path, '..')) {
                throw new HttpError(400, 'Fichier invalide.');
            }
            if ($this->sectionAutoPublish($row['wedding_id'], 'gallery')) {
                $row['status'] = 'published';
            }
        }
        if ($t === 'testimonials') {
            $content = $row['content'] ?? null;
            if (! is_string($content) || trim($content) === '') {
                throw new HttpError(400, 'Message vide.');
            }
            if (count(preg_split('/\s+/u', trim($content))) > self::TESTIMONIAL_MAX_WORDS) {
                throw new HttpError(400, 'Message trop long ('.self::TESTIMONIAL_MAX_WORDS.' mots maximum).');
            }
            if ($this->sectionAutoPublish($row['wedding_id'] ?? null, 'testimonials')) {
                $row['status'] = 'published';
            }
        }

        return $row;
    }

    private function isPending(array $row): bool
    {
        return ! array_key_exists('status', $row) || $row['status'] === null || $row['status'] === 'pending';
    }

    /** Galerie / livre d'or en « publication immédiate » (option de la section). */
    private function sectionAutoPublish(mixed $weddingId, string $sectionType): bool
    {
        if (! is_string($weddingId) || ! ShortCode::isUuid($weddingId)) {
            return false;
        }

        return Pg::first(
            "select 1 as ok from sections where wedding_id = ? and type = ? and enabled = true
                and content->>'auto_publish' = 'true' limit 1",
            [$weddingId, $sectionType],
        ) !== null;
    }

    /** Références croisées (event_id, guest_id…) : même mariage obligatoire. */
    private function assertRefs(array $def, array $row, string $weddingId): void
    {
        foreach ($def['sameWeddingRefs'] as $ref) {
            if (! array_key_exists($ref['column'], $row)) {
                continue;
            }
            if (! Policies::refBelongsToWedding($ref['table'], $row[$ref['column']], $weddingId)) {
                throw new HttpError(403, 'Référence vers un autre mariage refusée.');
            }
        }
        $this->assertArrayRefs($def, $row, $weddingId);
    }

    /** Tableaux d'identifiants (ex. étapes d'un lien de partage) : tous du même mariage. */
    private function assertArrayRefs(array $def, array $row, string $weddingId): void
    {
        foreach ($def['sameWeddingArrayRefs'] ?? [] as $ref) {
            if (! array_key_exists($ref['column'], $row)) {
                continue;
            }
            if (! Policies::refsBelongToWedding($ref['table'], $row[$ref['column']], $weddingId)) {
                throw new HttpError(400, 'Étape inconnue ou d\'un autre mariage.');
            }
        }
    }

    /** Bornes des textes libres des liens de partage. */
    private function assertShareLinkTexts(string $t, array $row): void
    {
        if ($t !== 'share_links') {
            return;
        }
        if (array_key_exists('label', $row) && (! is_string($row['label']) || mb_strlen($row['label']) > 80)) {
            throw new HttpError(400, 'Nom du lien invalide (80 caractères maximum).');
        }
        if (array_key_exists('message', $row) && $row['message'] !== null && (! is_string($row['message']) || mb_strlen($row['message']) > 2000)) {
            throw new HttpError(400, 'Message trop long (2000 caractères maximum).');
        }
    }
}

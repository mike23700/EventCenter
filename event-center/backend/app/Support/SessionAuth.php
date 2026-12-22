<?php

namespace App\Support;

use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Cookie;

/**
 * Sessions (table `sessions`) et cookie « ec_session » — mêmes règles que
 * server/src/auth/*.ts. Le cookie est signé au format de cookie-parser
 * (« s:<jeton>.<HMAC-SHA256 base64 sans => ») avec SESSION_SECRET : un
 * administrateur connecté via l'API Node le reste avec l'API Laravel, et
 * inversement (même secret dans les deux .env).
 */
final class SessionAuth
{
    public const COOKIE = 'ec_session';

    private const TTL_SECONDS = 30 * 24 * 60 * 60; // 30 jours

    /** Hash bcrypt factice : comparé quand l'email est inconnu (temps constant). */
    public const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8.Y1g6iHq9mJk5nGJ3Fz4H5xYyGQ6e';

    public static function secret(): string
    {
        $secret = (string) config('eventcenter.session_secret');
        $weak = $secret === '' || strlen($secret) < 32 || preg_match('/change-me/i', $secret);
        if ($weak) {
            if (app()->environment('production')) {
                throw new \RuntimeException('SESSION_SECRET absent, trop court (< 32 caractères) ou laissé à sa valeur d\'exemple.');
            }

            return $secret !== '' ? $secret : 'dev-secret-change-me';
        }

        return $secret;
    }

    private static function signature(string $value): string
    {
        return rtrim(base64_encode(hash_hmac('sha256', $value, self::secret(), true)), '=');
    }

    /** Valeur du cookie signé (avant encodage URL, fait par Symfony). */
    public static function sign(string $value): string
    {
        return 's:'.$value.'.'.self::signature($value);
    }

    /** Jeton contenu dans un cookie signé, ou null si la signature est fausse. */
    public static function unsign(?string $cookie): ?string
    {
        if (! is_string($cookie) || ! str_starts_with($cookie, 's:')) {
            return null;
        }
        $signed = substr($cookie, 2);
        $dot = strrpos($signed, '.');
        if ($dot === false) {
            return null;
        }
        $value = substr($signed, 0, $dot);

        return hash_equals(self::signature($value), substr($signed, $dot + 1)) ? $value : null;
    }

    /** Utilisateur courant (posé par le middleware AttachUser), ou null. */
    public static function current(Request $request): ?array
    {
        return $request->attributes->get('currentUser');
    }

    /** @return array{id: string, email: string, role: string}|null */
    public static function userFromRequest(Request $request): ?array
    {
        $token = self::unsign($request->cookies->get(self::COOKIE));
        if ($token === null || ! preg_match('/^[0-9a-f]{64}$/', $token)) {
            return null;
        }
        $row = Pg::first(
            'select u.id, u.email, u.role
               from sessions s
               join users u on u.id = s.user_id
              where s.token = ? and s.expires_at > now()',
            [$token],
        );

        return $row ? ['id' => (string) $row['id'], 'email' => (string) $row['email'], 'role' => (string) $row['role']] : null;
    }

    /** Crée une session ; renvoie le cookie à poser. */
    public static function create(string $userId): Cookie
    {
        $token = bin2hex(random_bytes(32));
        $expires = time() + self::TTL_SECONDS;
        Pg::statement(
            'insert into sessions (token, user_id, expires_at) values (?, ?, to_timestamp(?))',
            [$token, $userId, $expires],
        );

        return self::cookie(self::sign($token), $expires);
    }

    public static function destroy(Request $request): void
    {
        $token = self::unsign($request->cookies->get(self::COOKIE));
        if ($token !== null) {
            Pg::statement('delete from sessions where token = ?', [$token]);
        }
    }

    /** Cookie d'effacement (mêmes attributs que la pose). */
    public static function forget(): Cookie
    {
        return self::cookie('', 1);
    }

    private static function cookie(string $value, int $expires): Cookie
    {
        return Cookie::create(
            self::COOKIE,
            $value,
            $expires,
            '/',
            null,
            (bool) config('eventcenter.cookie_secure'),
            true,   // httpOnly
            false,  // raw = false → encodage URL, comme Express
            Cookie::SAMESITE_LAX,
        );
    }

    /** Forme attendue par le front (ancien `User` Supabase). */
    public static function toAppUser(array $u): array
    {
        return ['id' => $u['id'], 'email' => $u['email'], 'app_metadata' => ['role' => $u['role']]];
    }

    public static function hashPassword(string $password): string
    {
        // Préfixe $2a$ : lisible aussi par bcryptjs (API Node) pendant la transition.
        $hash = password_hash($password, PASSWORD_BCRYPT, ['cost' => 10]);

        return str_starts_with($hash, '$2y$') ? '$2a$'.substr($hash, 4) : $hash;
    }

    public static function verifyPassword(string $password, string $hash): bool
    {
        return password_verify($password, $hash);
    }

    /** @return array{id: string, email: string, role: string, password_hash: string}|null */
    public static function findUserByEmail(string $email): ?array
    {
        return Pg::first('select id, email, role, password_hash from users where email = ?', [strtolower(trim($email))]);
    }

    /** @return array{id: string, email: string, role: string} */
    public static function createUser(string $email, string $passwordHash, string $role): array
    {
        return Pg::first(
            'insert into users (id, email, password_hash, role) values (?, ?, ?, ?) returning id, email, role',
            [Pg::uuid(), $email, $passwordHash, $role],
        );
    }

    public static function purgeExpired(): int
    {
        return Pg::statement('delete from sessions where expires_at < now()');
    }
}

<?php

namespace Tests\Feature;

use App\Support\SessionAuth;
use Tests\TestCase;

/**
 * Contrôles sans base de données : format du cookie de session (compatible
 * avec l'API Node), protections HTTP, formats d'erreur.
 */
class SecurityTest extends TestCase
{
    public function test_cookie_compatible_avec_cookie_parser_de_node(): void
    {
        // Valeur produite par cookie-signature (Node) avec le même secret.
        $node = 's:'.str_repeat('a', 64).'.vvHSNTS1/xA7hXmuZMBdW7nNlkH2/Mmqhr8Rwo5BJEY';
        $this->assertSame($node, SessionAuth::sign(str_repeat('a', 64)));
        $this->assertSame(str_repeat('a', 64), SessionAuth::unsign($node));
    }

    public function test_cookie_falsifie_refuse(): void
    {
        $this->assertNull(SessionAuth::unsign('s:'.str_repeat('a', 64).'.signature-fausse'));
        $this->assertNull(SessionAuth::unsign(str_repeat('a', 64)));
        $this->assertNull(SessionAuth::unsign(null));
    }

    public function test_hash_compatible_bcryptjs(): void
    {
        $hash = SessionAuth::hashPassword('MotDePasse-123');
        $this->assertStringStartsWith('$2a$', $hash);
        $this->assertTrue(SessionAuth::verifyPassword('MotDePasse-123', $hash));
        $this->assertFalse(SessionAuth::verifyPassword('mauvais', $hash));
        $this->assertSame(60, strlen(SessionAuth::DUMMY_HASH));
    }

    public function test_table_inconnue_ou_interdite(): void
    {
        $this->getJson('/api/db/users')->assertStatus(404)
            ->assertExactJson(['data' => null, 'error' => ['message' => 'Table inconnue: users']]);
        $this->getJson('/api/db/sessions')->assertStatus(404);
    }

    public function test_route_api_inconnue(): void
    {
        $this->getJson('/api/nimporte-quoi')->assertStatus(404)
            ->assertExactJson(['data' => null, 'error' => ['message' => 'Introuvable.']]);
    }

    public function test_ecriture_anonyme_refusee_sans_base(): void
    {
        $this->patchJson('/api/db/guests?eq.id=x', ['name' => 'x'])->assertStatus(403);
        $this->deleteJson('/api/db/guests?eq.id=x')->assertStatus(403);
        $this->postJson('/api/db/weddings', ['name' => 'x'])->assertStatus(403);
    }

    public function test_origine_etrangere_refusee(): void
    {
        $this->withHeaders(['Origin' => 'https://site-pirate.example'])
            ->postJson('/api/auth/logout')
            ->assertStatus(403)
            ->assertExactJson(['data' => null, 'error' => ['message' => 'Origine de la requête refusée.']]);
    }

    public function test_corps_json_trop_gros(): void
    {
        $big = str_repeat('x', 1024 * 1024 + 10);
        $this->call('POST', '/api/auth/login', [], [], [], ['CONTENT_TYPE' => 'application/json'], json_encode(['email' => $big]))
            ->assertStatus(413);
    }

    public function test_entetes_de_securite_et_cache(): void
    {
        $r = $this->getJson('/api/db/users');
        $r->assertHeader('X-Content-Type-Options', 'nosniff');
        $r->assertHeader('X-Frame-Options', 'SAMEORIGIN');
        $r->assertHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        $this->assertStringContainsString('no-cache', (string) $r->headers->get('Cache-Control'));
    }

    public function test_x_forwarded_for_ignore_sans_proxy_de_confiance(): void
    {
        $this->app['router']->get('/api/_ip', fn (\Illuminate\Http\Request $r) => response()->json(['ip' => $r->ip()]));
        $this->withHeaders(['X-Forwarded-For' => '6.6.6.6'])->getJson('/api/_ip')
            ->assertJson(['ip' => '127.0.0.1']);
    }

    public function test_connexion_requiert_identifiants(): void
    {
        $this->postJson('/api/auth/login', [])->assertStatus(400)
            ->assertExactJson(['error' => 'Email et mot de passe requis.']);
    }

    public function test_etag_et_304_meme_avec_suffixe_gzip_d_apache(): void
    {
        $this->app['router']->middleware('api')->get('/api/_etag', fn () => response()->json(['a' => 1]));
        $etag = $this->getJson('/api/_etag')->headers->get('ETag');
        $this->assertNotEmpty($etag);
        $this->withHeaders(['If-None-Match' => $etag])->getJson('/api/_etag')->assertStatus(304);
        $gz = substr($etag, 0, -1).'-gzip"';
        $this->withHeaders(['If-None-Match' => $gz])->getJson('/api/_etag')->assertStatus(304);
    }
}

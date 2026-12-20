<?php

namespace App\Http\Controllers;

use App\Support\Json;
use App\Support\RateLimit;
use App\Support\SessionAuth;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** /api/auth/* — portage de server/src/auth/routes.ts (mêmes réponses). */
class AuthController extends Controller
{
    public function login(Request $request): JsonResponse
    {
        $body = Json::body($request);
        $email = strtolower(trim((string) (Json::field($body, 'email') ?? '')));
        $password = (string) (Json::field($body, 'password') ?? '');
        if ($email === '' || $password === '') {
            return Json::response(['error' => 'Email et mot de passe requis.'], 400);
        }
        if (mb_strlen($email) > 200 || mb_strlen($password) > 200) {
            return Json::response(['error' => 'Identifiants invalides.'], 400);
        }

        // Anti force brute : 10 essais / 15 min par IP, et 5 par compte visé.
        $ip = RateLimit::clientKey($request);
        if (! RateLimit::hit('login-ip', $ip, 15 * 60, 10) || ! RateLimit::hit('login-email', $email, 15 * 60, 5)) {
            return Json::response(['error' => 'Trop de tentatives de connexion. Réessayez dans 15 minutes.'], 429, ['Retry-After' => '900']);
        }

        $user = SessionAuth::findUserByEmail($email);
        $valid = SessionAuth::verifyPassword($password, $user['password_hash'] ?? SessionAuth::DUMMY_HASH);
        if (! $user || ! $valid) {
            return Json::response(['error' => 'Identifiants invalides.'], 401);
        }
        RateLimit::reset('login-email', $email);
        RateLimit::reset('login-ip', $ip);

        $cookie = SessionAuth::create((string) $user['id']);

        return Json::response(['user' => SessionAuth::toAppUser($user)])->withCookie($cookie);
    }

    public function logout(Request $request): JsonResponse
    {
        SessionAuth::destroy($request);

        return Json::response(['ok' => true])->withCookie(SessionAuth::forget());
    }

    public function session(Request $request): JsonResponse
    {
        $user = SessionAuth::current($request);

        return Json::response(['user' => $user ? SessionAuth::toAppUser($user) : null]);
    }
}

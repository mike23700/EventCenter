<?php

namespace App\Http\Controllers;

use App\Support\Json;
use App\Support\SessionAuth;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** /api/admin/* — portage de server/src/routes/admin.ts. */
class AdminController extends Controller
{
    /** Crée (ou réutilise) le compte client d'un événement. Super-admin uniquement. */
    public function createClient(Request $request): JsonResponse
    {
        if ((SessionAuth::current($request)['role'] ?? null) !== 'super_admin') {
            return Json::response(['error' => 'Accès réservé au super-admin.'], 403);
        }
        $body = Json::body($request);
        $email = strtolower(trim((string) (Json::field($body, 'email') ?? '')));
        $password = (string) (Json::field($body, 'password') ?? '');
        if (! preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/', $email) || mb_strlen($email) > 200
            || mb_strlen($password) < 8 || mb_strlen($password) > 200) {
            return Json::response(['error' => 'Email valide et mot de passe (8 caractères minimum) requis.'], 400);
        }

        $existing = SessionAuth::findUserByEmail($email);
        if ($existing) {
            // Un compte super-admin ne doit jamais être rattaché comme client.
            if ($existing['role'] !== 'client') {
                return Json::response(['error' => 'Cet email appartient à un compte administrateur.'], 409);
            }

            return Json::response(['id' => $existing['id'], 'reused' => true]);
        }
        $user = SessionAuth::createUser($email, SessionAuth::hashPassword($password), 'client');

        return Json::response(['id' => $user['id'], 'reused' => false]);
    }
}

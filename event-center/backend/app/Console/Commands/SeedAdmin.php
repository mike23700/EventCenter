<?php

namespace App\Console\Commands;

use App\Support\Pg;
use App\Support\SessionAuth;
use Illuminate\Console\Command;

/** Crée le super-admin, ou change son mot de passe (server/src/seed.ts). */
class SeedAdmin extends Command
{
    protected $signature = 'admin:seed {email} {password}';

    protected $description = 'Crée (ou met à jour) le compte super-admin';

    public function handle(): int
    {
        $email = strtolower(trim((string) $this->argument('email')));
        $password = (string) $this->argument('password');
        if (! str_contains($email, '@') || strlen($password) < 10) {
            $this->error('Usage : php artisan admin:seed <email> <mot de passe de 10 caractères minimum>');

            return self::FAILURE;
        }
        $hash = SessionAuth::hashPassword($password);
        $existing = SessionAuth::findUserByEmail($email);
        if ($existing) {
            Pg::statement('update users set password_hash = ?, role = ? where id = ?', [$hash, 'super_admin', $existing['id']]);
            $this->info("Compte existant mis à jour : {$email} (super_admin)");
        } else {
            SessionAuth::createUser($email, $hash, 'super_admin');
            $this->info("Compte super-admin créé : {$email}");
        }

        return self::SUCCESS;
    }
}

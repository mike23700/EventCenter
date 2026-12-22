<?php

namespace App\Http\Controllers;

use App\Support\HttpError;
use App\Support\Json;
use App\Support\Policies;
use App\Support\RateLimit;
use App\Support\SessionAuth;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;

/**
 * Envoi / suppression de fichiers (/api/upload) — portage de server/src/routes/upload.ts.
 * Stockage : <UPLOADS_DIR>/<bucket>/<dossier>/<horodatage>-<aléatoire>.<ext>
 * (public_html/uploads en production, servi directement par Apache).
 *
 * Attention o2switch : upload_max_filesize et post_max_size (PHP) doivent
 * être ≥ 210 Mo pour les vidéos de 200 Mo (cPanel → Sélecteur PHP → Options).
 */
class UploadController extends Controller
{
    private const BUCKETS = ['media', 'covers', 'logos'];

    /**
     * Liste blanche : l'EXTENSION décide du type servi. HTML, SVG, JS, PDF,
     * archives… sont refusés (servis depuis le même domaine que l'admin).
     */
    private const KINDS = [
        'jpg' => ['image', ['image/jpeg']],
        'jpeg' => ['image', ['image/jpeg']],
        'png' => ['image', ['image/png']],
        'webp' => ['image', ['image/webp']],
        'gif' => ['image', ['image/gif']],
        'heic' => ['image', ['image/heic', 'image/heif']],
        'mp4' => ['video', ['video/mp4']],
        'm4v' => ['video', ['video/mp4', 'video/x-m4v']],
        'mov' => ['video', ['video/quicktime']],
        'webm' => ['video', ['video/webm', 'audio/webm']],
        'mp3' => ['audio', ['audio/mpeg', 'audio/mp3']],
        'm4a' => ['audio', ['audio/mp4', 'audio/x-m4a', 'audio/aac']],
        'aac' => ['audio', ['audio/aac']],
        'wav' => ['audio', ['audio/wav', 'audio/x-wav', 'audio/wave']],
        'ogg' => ['audio', ['audio/ogg', 'video/ogg']],
    ];

    private const MAX_BY_KIND = ['image' => 10 * 1024 * 1024, 'audio' => 15 * 1024 * 1024, 'video' => 200 * 1024 * 1024];

    // Dossier de dépôt des invités : weddings/<slug>/galerie-invites
    private const GUEST_FOLDER_RE = '#^weddings/([a-z0-9-]+)/galerie-invites$#';

    public function store(Request $request): JsonResponse
    {
        $user = SessionAuth::current($request);
        $bucket = (string) $request->input('bucket', '');
        if (! in_array($bucket, self::BUCKETS, true)) {
            throw new HttpError(400, 'Bucket inconnu.');
        }
        $folder = $this->sanitize((string) $request->input('folder', 'uploads'));

        $file = $request->file('file');
        if (! $file instanceof UploadedFile) {
            throw new HttpError(400, 'Aucun fichier reçu.');
        }
        if (! $file->isValid()) {
            // Fichier coupé par PHP (upload_max_filesize / post_max_size).
            if (in_array($file->getError(), [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true)) {
                throw new HttpError(413, 'Fichier trop volumineux.');
            }
            throw new HttpError(400, 'Envoi impossible.');
        }

        $ext = strtolower($file->getClientOriginalExtension());
        $rule = self::KINDS[$ext] ?? null;
        $mime = (string) $file->getClientMimeType();
        // Certains téléphones envoient un type générique pour les vidéos : accepté,
        // mais jamais un type incohérent avec l'extension.
        $genericMime = $mime === '' || $mime === 'application/octet-stream';
        if (! $rule || (! $genericMime && ! in_array($mime, $rule[1], true))) {
            throw new HttpError(400, 'Type de fichier non autorisé (images JPG/PNG/WebP/GIF, vidéos MP4/MOV/WebM, audio MP3/M4A/WAV/OGG).');
        }
        $kind = $rule[0];
        $this->assertContentMatches($file, $kind);

        if (! $user) {
            // Visiteur : uniquement photos/vidéos dans la galerie d'un événement accessible.
            if ($bucket !== 'media') {
                throw new HttpError(401, 'Non authentifié.');
            }
            if (! preg_match(self::GUEST_FOLDER_RE, $folder, $m) || ! $this->anonSlugAllowed($m[1])) {
                throw new HttpError(403, 'Dossier non autorisé.');
            }
            if ($kind === 'audio') {
                throw new HttpError(400, 'Type de fichier non autorisé.');
            }
            if (! RateLimit::hit('anon-upload', RateLimit::clientKey($request), 60 * 60, 40)) {
                throw new HttpError(429, "Trop d'envois depuis cet appareil. Réessayez plus tard.");
            }
        } elseif ($user['role'] !== 'super_admin') {
            // Client : uniquement dans les dossiers de SES événements.
            $ok = false;
            foreach (Policies::ownedSlugs($user['id']) as $s) {
                $ok = $ok || $folder === "weddings/{$s}" || str_starts_with($folder, "weddings/{$s}/");
            }
            if (! $ok) {
                throw new HttpError(403, 'Dossier non autorisé.');
            }
        }

        // Limite propre au type (une image de 90 Mo n'a rien à faire ici).
        if ($file->getSize() > self::MAX_BY_KIND[$kind]) {
            throw new HttpError(413, 'Fichier trop volumineux.');
        }

        $base = $this->bucketDir($bucket);
        $dir = $base.($folder !== '' ? '/'.$folder : '');
        if (! str_starts_with($dir, $base)) {
            throw new HttpError(400, 'Chemin invalide.');
        }
        if (! is_dir($dir) && ! @mkdir($dir, 0755, true) && ! is_dir($dir)) {
            throw new \RuntimeException("Impossible de créer le dossier {$dir}");
        }
        // Nom aléatoire, extension de la liste blanche : jamais le nom d'origine.
        $name = ((int) floor(microtime(true) * 1000)).'-'.bin2hex(random_bytes(6)).'.'.$ext;
        $file->move($dir, $name);

        return Json::response(['path' => implode('/', array_filter([$folder, $name], static fn ($p) => $p !== ''))]);
    }

    public function destroy(Request $request): JsonResponse
    {
        $user = SessionAuth::current($request);
        if (! $user) {
            throw new HttpError(401, 'Non authentifié.');
        }
        $bucket = (string) $request->query('bucket', '');
        $filePath = (string) $request->query('path', '');
        if (! in_array($bucket, self::BUCKETS, true) || $filePath === '') {
            throw new HttpError(400, 'Paramètres invalides.');
        }
        $safe = $this->sanitize($filePath);
        if ($user['role'] !== 'super_admin') {
            $ok = false;
            foreach (Policies::ownedSlugs($user['id']) as $s) {
                $ok = $ok || str_starts_with($safe, "weddings/{$s}/");
            }
            if (! $ok) {
                throw new HttpError(403, 'Fichier non autorisé.');
            }
        }
        $base = $this->bucketDir($bucket);
        $full = $base.'/'.$safe;
        if ($safe === '' || ! str_starts_with($full, $base.'/')) {
            throw new HttpError(400, 'Chemin invalide.');
        }
        if (is_file($full)) {
            @unlink($full);
        }

        return Json::response(['ok' => true]);
    }

    /**
     * Contenu réel du fichier (et pas seulement le type annoncé par le
     * navigateur) : une image doit être une image, une vidéo une vidéo… Refuse
     * surtout une page HTML, un SVG ou un script renommés en « .jpg ».
     */
    private function assertContentMatches(UploadedFile $file, string $kind): void
    {
        if (! function_exists('finfo_open')) {
            return; // extension fileinfo absente : on garde les autres contrôles
        }
        $real = strtolower((string) (new \finfo(FILEINFO_MIME_TYPE))->file($file->getPathname()));
        $dangerous = str_starts_with($real, 'text/') || str_contains($real, 'html') || str_contains($real, 'svg')
            || str_contains($real, 'xml') || str_contains($real, 'php') || str_contains($real, 'javascript')
            || str_contains($real, 'x-executable') || str_contains($real, 'x-sharedlib');
        $ok = match ($kind) {
            'image' => str_starts_with($real, 'image/'),
            // Vidéos / sons : certains conteneurs (MOV, M4A…) sont mal reconnus
            // (application/octet-stream) — accepté, sauf contenu dangereux.
            'video' => str_starts_with($real, 'video/') || str_starts_with($real, 'audio/') || $real === 'application/octet-stream',
            'audio' => str_starts_with($real, 'audio/') || str_starts_with($real, 'video/') || $real === 'application/octet-stream',
            default => false,
        };
        if ($dangerous || ! $ok) {
            throw new HttpError(400, 'Le contenu du fichier ne correspond pas à son type.');
        }
    }

    private function bucketDir(string $bucket): string
    {
        return rtrim((string) config('eventcenter.uploads_dir'), '/').'/'.$bucket;
    }

    /** Segments sûrs uniquement (ni « .. », ni caractères spéciaux). */
    private function sanitize(string $input): string
    {
        $parts = [];
        foreach (explode('/', $input) as $s) {
            $s = preg_replace('/[^A-Za-z0-9._-]/', '-', trim($s));
            if ($s !== '' && $s !== '.' && $s !== '..') {
                $parts[] = $s;
            }
        }

        return implode('/', $parts);
    }

    private function anonSlugAllowed(string $slug): bool
    {
        $row = \App\Support\Pg::first('select id from weddings where slug = ?', [$slug]);

        return $row ? Policies::weddingIsAccessible((string) $row['id']) : false;
    }
}

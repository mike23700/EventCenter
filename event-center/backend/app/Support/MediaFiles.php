<?php

namespace App\Support;

/**
 * Fichiers sur le disque liés aux lignes supprimées en base : une photo ou
 * une vidéo retirée de la galerie, ou un événement supprimé, ne doit pas
 * laisser ses fichiers occuper l'hébergement.
 */
final class MediaFiles
{
    private const BUCKETS = ['media', 'covers', 'logos'];

    /** Fichier d'une ligne « media » supprimée (sauf s'il sert encore ailleurs). */
    public static function deleteMediaFile(?string $storagePath): void
    {
        $safe = self::safeRelative($storagePath);
        if ($safe === null) {
            return;
        }
        // Même fichier référencé par une autre ligne : on le garde.
        if (Pg::first('select 1 from media where storage_path = ? limit 1', [$storagePath]) !== null) {
            return;
        }
        $full = self::bucketDir('media').'/'.$safe;
        if (is_file($full)) {
            @unlink($full);
        }
    }

    /** Dossiers weddings/<slug> de tous les espaces (photos, couvertures, logos). */
    public static function deleteWeddingFolders(?string $slug): void
    {
        if (! is_string($slug) || ! preg_match('/^[a-z0-9][a-z0-9-]{0,99}$/', $slug)) {
            return;
        }
        // Un autre événement utilise encore ce nom (ne devrait pas arriver) : on garde.
        if (Pg::first('select 1 from weddings where slug = ? limit 1', [$slug]) !== null) {
            return;
        }
        foreach (self::BUCKETS as $bucket) {
            $dir = self::bucketDir($bucket).'/weddings/'.$slug;
            if (is_dir($dir) && ! is_link($dir)) {
                self::removeTree($dir);
            }
        }
    }

    private static function bucketDir(string $bucket): string
    {
        return rtrim((string) config('eventcenter.uploads_dir'), '/').'/'.$bucket;
    }

    /** Chemin relatif sûr (pas d'URL, pas de « .. »), sinon null. */
    private static function safeRelative(?string $path): ?string
    {
        if (! is_string($path) || $path === '' || str_contains($path, '://') || str_starts_with($path, '/')) {
            return null;
        }
        $parts = explode('/', $path);
        foreach ($parts as $p) {
            if ($p === '' || $p === '.' || $p === '..' || ! preg_match('/^[A-Za-z0-9._-]+$/', $p)) {
                return null;
            }
        }

        return implode('/', $parts);
    }

    private static function removeTree(string $dir): void
    {
        $items = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($items as $item) {
            $item->isDir() && ! $item->isLink() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
        }
        @rmdir($dir);
    }
}

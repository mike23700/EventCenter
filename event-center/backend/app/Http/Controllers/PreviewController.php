<?php

namespace App\Http\Controllers;

use App\Support\EventWording;
use App\Support\Pg;
use App\Support\Policies;
use App\Support\ShortCode;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/**
 * Aperçu des liens partagés (WhatsApp, Facebook, SMS…) pour /w/:slug —
 * portage de server/src/routes/og.ts. Les robots d'aperçu n'exécutent pas
 * le JavaScript : on injecte dans index.html le titre, la description et la
 * photo de couverture. Lien personnel (?i=) : l'aperçu s'adresse à l'invité
 * par son prénom ; lien par étape (?l=) : il cite les étapes.
 */
class PreviewController extends Controller
{
    private const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

    public function __invoke(Request $request, string $slug): Response
    {
        $indexPath = rtrim((string) config('eventcenter.frontend_dist'), '/').'/index.html';
        if (! is_file($indexPath)) {
            abort(404);
        }
        $html = (string) file_get_contents($indexPath);
        $plain = fn () => response($html, 200, ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'no-cache']);

        $w = Pg::first(
            'select w.id, w.name, w.secondary_name, w.cover_image, w.logo, w.theme, w.event_type
               from weddings w where w.slug = ? and w.id in ('.Policies::ACCESSIBLE_WEDDINGS_SQL.') limit 1',
            [$slug],
        );
        if (! $w) {
            return $plain();
        }

        $couple = $w['secondary_name'] ? "{$w['name']} & {$w['secondary_name']}" : (string) $w['name'];
        $sec = Pg::first("select content from sections where wedding_id = ? and type = 'cover' and enabled = true order by position limit 1", [$w['id']]);
        $ev = Pg::first('select date, location_title from wedding_events where wedding_id = ? and parent_id is null and date is not null order by date limit 1', [$w['id']]);
        $cover = is_object($sec['content'] ?? null) ? $sec['content'] : new \stdClass;
        $theme = is_object($w['theme']) ? $w['theme'] : new \stdClass;

        $image = null;
        if (is_string($theme->ogImage ?? null) && $theme->ogImage !== '') {
            $image = "/uploads/media/{$theme->ogImage}";
        } elseif (is_string($cover->image_mobile ?? null) && $cover->image_mobile !== '') {
            $image = "/uploads/covers/{$cover->image_mobile}";
        } elseif (is_string($cover->image_desktop ?? null) && $cover->image_desktop !== '') {
            $image = "/uploads/covers/{$cover->image_desktop}";
        } elseif ($w['cover_image']) {
            $image = "/uploads/covers/{$w['cover_image']}";
        } elseif ($w['logo']) {
            $image = "/uploads/logos/{$w['logo']}";
        }

        $dateLabel = is_string($cover->date ?? null) ? $cover->date : '';
        if ($dateLabel === '' && ! empty($ev['date'])) {
            $d = (new \DateTimeImmutable($ev['date']))->setTimezone(new \DateTimeZone('Africa/Douala'));
            $dateLabel = $d->format('j').' '.self::MONTHS[(int) $d->format('n') - 1].' '.$d->format('Y');
            if (! empty($ev['location_title'])) {
                $dateLabel .= ' · '.$ev['location_title'];
            }
        }

        $title = "{$couple} — Invitation";
        $description = $dateLabel !== ''
            ? "{$dateLabel}. Vous êtes invité(e) : ouvrez votre invitation."
            : 'Vous êtes invité(e) : ouvrez votre invitation.';

        $linkCode = $request->query('l');
        if (ShortCode::isLink($linkCode)) {
            $names = array_column(Pg::select(
                'select e.name from share_links l join wedding_events e on e.id = any(l.event_ids) and e.wedding_id = l.wedding_id
                  where l.wedding_id = ? and l.code = ? order by e.position',
                [$w['id'], $linkCode],
            ), 'name');
            if ($names) {
                $list = count($names) > 1 ? implode(', ', array_slice($names, 0, -1)).' et '.end($names) : $names[0];
                $description = ($dateLabel !== '' ? "{$dateLabel}. " : '')."Vous êtes invité(e) : {$list}. Ouvrez votre invitation.";
            }
        }

        $token = $request->query('i');
        $byUuid = ShortCode::isUuid($token);
        if ($byUuid || ShortCode::isGuest($token)) {
            $g = Pg::first(
                'select name from guests where wedding_id = ? and '.($byUuid ? 'qr_token = ?::uuid' : 'short_code = ?').' limit 1',
                [$w['id'], $token],
            );
            if (! empty($g['name'])) {
                $first = preg_split('/\s+/u', trim((string) $g['name']))[0];
                $wording = EventWording::of($w['event_type']);
                $title = "{$first}, vous êtes {$wording['verb']} {$wording['inviteTo']} {$couple}";
                $description = $dateLabel !== ''
                    ? "{$dateLabel}. Votre invitation personnelle et votre pass d'entrée vous attendent."
                    : "Votre invitation personnelle et votre pass d'entrée vous attendent.";
            }
        }

        $base = (string) config('eventcenter.site_url') ?: $request->getSchemeAndHttpHost();
        $url = $base.$request->getRequestUri();
        $esc = static fn (string $v) => htmlspecialchars($v, ENT_COMPAT | ENT_HTML5, 'UTF-8');
        $tags = [
            '<meta name="description" content="'.$esc($description).'" />',
            '<meta property="og:type" content="website" />',
            '<meta property="og:site_name" content="EVENTS ETAN" />',
            '<meta property="og:title" content="'.$esc($title).'" />',
            '<meta property="og:description" content="'.$esc($description).'" />',
            '<meta property="og:url" content="'.$esc($url).'" />',
            '<meta property="og:locale" content="fr_FR" />',
            '<meta name="twitter:card" content="'.($image ? 'summary_large_image' : 'summary').'" />',
            '<meta name="twitter:title" content="'.$esc($title).'" />',
            '<meta name="twitter:description" content="'.$esc($description).'" />',
        ];
        if ($image) {
            // Équivalent de encodeURI() : on garde « / », on encode le reste.
            $abs = $base.implode('/', array_map('rawurlencode', explode('/', $image)));
            $tags[] = '<meta property="og:image" content="'.$esc($abs).'" />';
            $tags[] = '<meta property="og:image:alt" content="'.$esc($couple).'" />';
            $tags[] = '<meta name="twitter:image" content="'.$esc($abs).'" />';
        }

        // Callbacks : un « $ » dans un nom ne doit pas être lu comme une référence.
        $out = preg_replace_callback('#<title>[\s\S]*?</title>#', fn () => '<title>'.$esc($title).'</title>', $html, 1);
        $out = preg_replace_callback('#</head>#', fn () => '    '.implode("\n    ", $tags)."\n  </head>", $out, 1);

        return response($out, 200, ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'no-cache']);
    }
}

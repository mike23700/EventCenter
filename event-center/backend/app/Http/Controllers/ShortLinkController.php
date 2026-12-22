<?php

namespace App\Http\Controllers;

use App\Support\Pg;
use App\Support\RateLimit;
use App\Support\ShortCode;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

/**
 * Liens courts GET /i/<code> (server/src/routes/shortLink.ts) :
 *  - code invité (8)        → /w/<slug>?i=<code>
 *  - code lien par étape (6) → /w/<slug>?l=<code>
 * Code inconnu : accueil, sans rien révéler.
 */
class ShortLinkController extends Controller
{
    public function __invoke(Request $request, string $code): RedirectResponse
    {
        RateLimit::enforce($request, 'short-link', 5 * 60, 120);
        $target = '/';
        if (ShortCode::isGuest($code)) {
            $row = Pg::first('select w.slug from guests g join weddings w on w.id = g.wedding_id where g.short_code = ? limit 1', [$code]);
            if ($row) {
                $target = '/w/'.rawurlencode($row['slug']).'?i='.$code;
            }
        } elseif (ShortCode::isLink($code)) {
            $row = Pg::first('select w.slug from share_links l join weddings w on w.id = l.wedding_id where l.code = ? limit 1', [$code]);
            if ($row) {
                $target = '/w/'.rawurlencode($row['slug']).'?l='.$code;
            }
        }

        return (new RedirectResponse($target, 302))->header('Cache-Control', 'no-store');
    }
}

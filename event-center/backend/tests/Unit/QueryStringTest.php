<?php

namespace Tests\Unit;

use App\Support\QueryString;
use Illuminate\Http\Request;
use PHPUnit\Framework\TestCase;

class QueryStringTest extends TestCase
{
    public function test_les_points_des_filtres_sont_conserves(): void
    {
        $r = Request::create('/api/db/guests?eq.wedding_id=abc&in.id=a,b&ilike.name=%25Jo%C3%ABl%25&order=name.desc&eq.wedding_id=autre');
        $q = QueryString::parse($r);
        $this->assertSame('abc', $q['eq.wedding_id']); // première valeur, comme Express
        $this->assertSame('a,b', $q['in.id']);
        $this->assertSame('%Joël%', $q['ilike.name']);
        $this->assertSame('name.desc', $q['order']);
    }
}

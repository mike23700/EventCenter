<?php

namespace Tests\Unit;

use App\Support\Pg;
use PHPUnit\Framework\TestCase;

class PgArrayTest extends TestCase
{
    public function test_lecture_des_tableaux_postgres(): void
    {
        $this->assertSame([], Pg::parseArray('{}'));
        $this->assertSame(['a', 'b'], Pg::parseArray('{a,b}'));
        $this->assertSame(['x"y', 'a\\b', 'c,d', null], Pg::parseArray('{"x\\"y","a\\\\b","c,d",NULL}'));
        $this->assertSame(
            ['4316fd12-cd02-4269-9741-8ab96eadeecb', 'dffb21c4-e94a-4a16-a1a2-041b7dc9e00d'],
            Pg::parseArray('{4316fd12-cd02-4269-9741-8ab96eadeecb,dffb21c4-e94a-4a16-a1a2-041b7dc9e00d}'),
        );
    }

    public function test_aller_retour(): void
    {
        $values = ['simple', 'avec "guillemets"', 'anti\\slash', 'vir,gule', '{accolade}'];
        $this->assertSame($values, Pg::parseArray(Pg::arrayLiteral($values)));
    }

    public function test_uuid_v4(): void
    {
        $this->assertMatchesRegularExpression('/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/', Pg::uuid());
    }
}

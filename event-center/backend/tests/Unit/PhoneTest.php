<?php

namespace Tests\Unit;

use App\Support\Phone;
use PHPUnit\Framework\TestCase;

/** Mêmes cas que src/lib/phone.ts (garder les trois implémentations identiques). */
class PhoneTest extends TestCase
{
    public function test_numeros_camerounais_et_etrangers(): void
    {
        $this->assertSame('699123456', Phone::normalize('699 12 34 56')['phone']);
        $this->assertSame('699123456', Phone::normalize('+237 699 12 34 56')['phone']);
        $this->assertSame('699123456', Phone::normalize('00237699123456')['phone']);
        $this->assertSame('+33612345678', Phone::normalize('+33 6 12 34 56 78')['phone']);
        $this->assertSame('+33612345678', Phone::normalize('06 12 34 56 78', '33')['phone']);
        $this->assertSame('', Phone::normalize('')['phone']);
    }

    public function test_numeros_refuses(): void
    {
        $this->assertNotNull(Phone::normalize('06 12 34 56 78')['error']); // pays inconnu
        $this->assertNotNull(Phone::normalize('699abc')['error']);
        $this->assertNotNull(Phone::normalize('12345')['error']);
    }

    public function test_cle_de_comparaison(): void
    {
        $this->assertSame('612345678', Phone::key('+33612345678'));
        $this->assertSame('699123456', Phone::key('699123456'));
    }
}

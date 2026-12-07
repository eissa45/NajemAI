<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class OrganizationSetting extends Model
{
    protected $fillable = [
        'organization_name', 'contact_name', 'phone', 'whatsapp', 'email', 'emirate', 'trade_license', 'trn', 'links',
    ];

    protected function casts(): array
    {
        return ['links' => 'array'];
    }

    /** The single settings row, created empty on first use. */
    public static function current(): self
    {
        return self::query()->firstOrCreate([]);
    }
}

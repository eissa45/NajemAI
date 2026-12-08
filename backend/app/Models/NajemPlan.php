<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class NajemPlan extends Model
{
    protected $table = 'najem_plans';

    protected $fillable = ['price_aed', 'active'];

    protected function casts(): array
    {
        return [
            'price_aed' => 'integer',
            'features' => 'array',
            'recommended' => 'boolean',
            'active' => 'boolean',
        ];
    }
}

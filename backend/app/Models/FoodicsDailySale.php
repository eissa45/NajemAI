<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One business day of closed Foodics sales, in fils. */
class FoodicsDailySale extends Model
{
    public $timestamps = false;

    protected $fillable = ['foodics_connection_id', 'business_date', 'orders', 'net_fils', 'vat_fils', 'total_fils', 'synced_at'];

    protected function casts(): array
    {
        return [
            'business_date' => 'date',
            'orders' => 'integer',
            'net_fils' => 'integer',
            'vat_fils' => 'integer',
            'total_fils' => 'integer',
            'synced_at' => 'datetime',
        ];
    }
}

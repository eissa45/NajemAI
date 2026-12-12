<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * An account's link to its Foodics point of sale. The token is encrypted with APP_KEY and never
 * leaves this server; the page sees only the business name and how far sales are synced.
 */
class FoodicsConnection extends Model
{
    protected $fillable = ['user_id', 'access_token', 'business_name', 'synced_through', 'sync_error'];

    protected $hidden = ['access_token'];

    protected function casts(): array
    {
        return [
            'access_token' => 'encrypted',
            'synced_through' => 'date',
        ];
    }

    public function days(): HasMany
    {
        return $this->hasMany(FoodicsDailySale::class);
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One business day's closing figures, entered by hand; amounts in fils. */
class DailyClosing extends Model
{
    protected $fillable = ['account_id', 'branch_id', 'business_date', 'orders', 'net_fils', 'vat_fils', 'total_fils', 'cash_fils', 'card_fils', 'note', 'entered_by'];

    protected function casts(): array
    {
        return [
            'business_date' => 'date',
            'branch_id' => 'integer',
            'orders' => 'integer',
            'net_fils' => 'integer',
            'vat_fils' => 'integer',
            'total_fils' => 'integer',
            'cash_fils' => 'integer',
            'card_fils' => 'integer',
        ];
    }
}

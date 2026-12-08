<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class NajemPayment extends Model
{
    public const PENDING = 'pending';

    public const COMPLETED = 'completed';

    public const FAILED = 'failed';

    public const CANCELED = 'canceled';

    protected $table = 'najem_payments';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'amount_fils' => 'integer',
            'vat_fils' => 'integer',
            'total_fils' => 'integer',
            'test' => 'boolean',
            'completed_at' => 'datetime',
        ];
    }
}

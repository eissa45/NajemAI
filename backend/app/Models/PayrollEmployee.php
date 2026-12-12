<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * An employee on an account's payroll. The person number and the account are encrypted with
 * APP_KEY and appear only in the salary file the owner downloads; everything shown, logged or
 * given to a model uses the last four characters.
 */
class PayrollEmployee extends Model
{
    protected $fillable = [
        'user_id', 'name', 'person_id', 'person_id_last4', 'routing_code', 'account', 'account_last4',
        'basic_fils', 'allowances_fils', 'active',
    ];

    protected $hidden = ['person_id', 'account'];

    protected function casts(): array
    {
        return [
            'person_id' => 'encrypted',
            'account' => 'encrypted',
            'basic_fils' => 'integer',
            'allowances_fils' => 'integer',
            'active' => 'boolean',
        ];
    }

    /** What the page and Najem Bot may see. */
    public function masked(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'person_id' => '••••'.$this->person_id_last4,
            'routing_code' => $this->routing_code,
            'account' => '••••'.$this->account_last4,
            'basic' => number_format($this->basic_fils / 100, 2, '.', ''),
            'allowances' => number_format($this->allowances_fils / 100, 2, '.', ''),
            'active' => $this->active,
        ];
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** An account's employer details for WPS salary files: its MOHRE establishment id and bank. */
class PayrollSetting extends Model
{
    protected $fillable = ['user_id', 'establishment_id', 'bank_routing_code'];
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * An account's link to Zoho Books. The tokens are encrypted with APP_KEY and never leave this
 * server; the page only sees the organisation and the chosen accounts.
 */
class ZohoBooksConnection extends Model
{
    protected $fillable = [
        'user_id', 'accounts_server', 'api_domain', 'refresh_token', 'access_token', 'access_expires_at',
        'organization_id', 'organization_name', 'currency_code',
        'expense_account_id', 'vat_account_id', 'payable_account_id', 'auto_push',
    ];

    protected $hidden = ['refresh_token', 'access_token'];

    protected function casts(): array
    {
        return [
            'refresh_token' => 'encrypted',
            'access_token' => 'encrypted',
            'access_expires_at' => 'datetime',
            'auto_push' => 'boolean',
        ];
    }

    /** Ready to receive entries: an organisation and all three accounts chosen. */
    public function ready(): bool
    {
        return filled($this->organization_id) && filled($this->expense_account_id)
            && filled($this->vat_account_id) && filled($this->payable_account_id);
    }
}

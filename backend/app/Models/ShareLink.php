<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A read-only link to a document or recording, with an optional expiry; only its hash is kept. */
class ShareLink extends Model
{
    protected $fillable = ['workspace_id', 'subject_type', 'subject_id', 'token_hash', 'expires_at', 'revoked_at', 'views', 'created_by'];

    protected $casts = ['expires_at' => 'datetime', 'revoked_at' => 'datetime'];

    public function active(): bool
    {
        return $this->revoked_at === null && ($this->expires_at === null || $this->expires_at->isFuture());
    }
}

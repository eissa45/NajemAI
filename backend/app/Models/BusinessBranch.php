<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/** A branch of an account, with the team members who close its day as cashiers. */
class BusinessBranch extends Model
{
    protected $fillable = ['account_id', 'name', 'archived_at'];

    protected function casts(): array
    {
        return ['archived_at' => 'datetime'];
    }

    public function cashiers(): BelongsToMany
    {
        return $this->belongsToMany(User::class, 'branch_cashiers', 'branch_id', 'user_id')->withTimestamps();
    }
}

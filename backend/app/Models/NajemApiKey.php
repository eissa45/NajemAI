<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/** A personal API key. Only its hash is stored; the key is shown to its owner once. */
class NajemApiKey extends Model
{
    public const PREFIX = 'nj_';

    public const MAX_ACTIVE = 10;

    protected $fillable = ['user_id', 'name', 'prefix', 'key_hash'];

    protected function casts(): array
    {
        return ['last_used_at' => 'datetime', 'revoked_at' => 'datetime'];
    }

    public static function hash(string $key): string
    {
        return hash('sha256', $key);
    }

    /** @return array{0: self, 1: string} the stored key and the key itself */
    public static function issue(int $userId, string $name): array
    {
        $key = self::PREFIX.Str::random(40);
        $record = self::create([
            'user_id' => $userId,
            'name' => $name,
            'prefix' => substr($key, 0, 9),
            'key_hash' => self::hash($key),
        ]);

        return [$record, $key];
    }

    public static function looksValid(string $key): bool
    {
        return (bool) preg_match('/^nj_[A-Za-z0-9]{40}$/', $key);
    }
}

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/** A personal API key. Only its hash is stored; the key is shown to its owner once. */
class NajemApiKey extends Model
{
    public const PREFIX = 'nj_';

    public const MAX_ACTIVE = 10;

    protected $fillable = ['user_id', 'name', 'prefix', 'key_hash', 'scopes'];

    /** What a key may do, chosen when it is created: read only, read and run, or also approve. */
    public const ACCESS = [
        'read' => ['workflows:read', 'approvals:read'],
        'run' => ['workflows:read', 'workflows:run', 'approvals:read'],
        'approve' => ['workflows:read', 'workflows:run', 'approvals:read', 'approvals:write'],
    ];

    protected function casts(): array
    {
        return ['last_used_at' => 'datetime', 'revoked_at' => 'datetime', 'scopes' => 'array'];
    }

    /** @return list<string> a key made before scopes existed may read and run, not approve */
    public function scopeList(): array
    {
        return $this->scopes ?? self::ACCESS['run'];
    }

    public function allows(string $scope): bool
    {
        return in_array($scope, $this->scopeList(), true);
    }

    /** read | run | approve */
    public function access(): string
    {
        $scopes = $this->scopeList();
        sort($scopes);
        foreach (self::ACCESS as $name => $preset) {
            sort($preset);
            if ($preset === $scopes) {
                return $name;
            }
        }

        return 'run';
    }

    public static function hash(string $key): string
    {
        return hash('sha256', $key);
    }

    /** @return array{0: self, 1: string} the stored key and the key itself */
    public static function issue(int $userId, string $name, string $access = 'run'): array
    {
        $key = self::PREFIX.Str::random(40);
        $record = self::create([
            'user_id' => $userId,
            'name' => $name,
            'prefix' => substr($key, 0, 9),
            'key_hash' => self::hash($key),
            'scopes' => self::ACCESS[$access] ?? self::ACCESS['run'],
        ]);

        return [$record, $key];
    }

    public static function looksValid(string $key): bool
    {
        return (bool) preg_match('/^nj_[A-Za-z0-9]{40}$/', $key);
    }
}

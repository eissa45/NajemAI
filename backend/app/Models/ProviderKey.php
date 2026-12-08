<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Throwable;

/**
 * A language-model key set from the admin panel. The secret is encrypted with APP_KEY and
 * never leaves this server; the panel only ever sees its last four characters.
 */
class ProviderKey extends Model
{
    public const PROVIDERS = ['anthropic', 'openai', 'gemini', 'openrouter'];

    protected $fillable = ['provider', 'secret', 'last4', 'updated_by'];

    protected $hidden = ['secret'];

    protected function casts(): array
    {
        return ['secret' => 'encrypted'];
    }

    /** The key to use: the one set in the admin panel, otherwise the server's .env value. */
    public static function secretFor(string $provider): ?string
    {
        try {
            $stored = static::query()->where('provider', $provider)->first()?->secret;
        } catch (Throwable) {
            $stored = null; // table not migrated yet, or APP_KEY changed: fall back to .env
        }

        $key = filled($stored) ? $stored : config("najem_llm.providers.$provider.key");

        return filled($key) ? (string) $key : null;
    }

    /** Where the active key comes from: admin, env or none. */
    public static function sourceFor(string $provider): string
    {
        try {
            if (static::query()->where('provider', $provider)->exists()) {
                return 'admin';
            }
        } catch (Throwable) {
            // fall through
        }

        return filled(config("najem_llm.providers.$provider.key")) ? 'env' : 'none';
    }
}

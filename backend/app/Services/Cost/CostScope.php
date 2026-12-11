<?php

namespace App\Services\Cost;

use Closure;

/**
 * Whether the work running now may spend money on outside APIs. An automation marked "no API
 * fees" runs inside CostScope::zeroApi(); while it does, LlmGateway refuses every call to a paid
 * model and the tool registry refuses every tool whose cost class is "api". The check is on the
 * server, before the call, and there is no automatic fallback to a paid provider.
 *
 * Cost classes used across Najem's tools:
 *  - code:    plain code on Najem's server (saving, search, scheduling, conflict checks).
 *  - hosting: code, but it keeps files on Najem's disk (storage).
 *  - compute: a local engine on hardware Najem runs (transcription, speech, image, video).
 *  - api:     a paid outside API (the language-model providers).
 */
final class CostScope
{
    public const CLASSES = ['code', 'hosting', 'compute', 'api'];

    private int $zeroApiDepth = 0;

    private ?string $reason = null;

    public static function current(): self
    {
        return app(self::class);
    }

    /** Runs $work with paid API calls refused. Nested scopes stay refused until the outermost ends. */
    public function zeroApi(Closure $work, string $reason = 'zero_api_budget'): mixed
    {
        $this->zeroApiDepth++;
        $previous = $this->reason;
        $this->reason ??= $reason;
        try {
            return $work();
        } finally {
            $this->zeroApiDepth--;
            $this->reason = $previous;
        }
    }

    public function paidApiAllowed(): bool
    {
        return $this->zeroApiDepth === 0;
    }

    /** @throws PaidCallBlocked */
    public function assertPaidApiAllowed(string $what): void
    {
        if (! $this->paidApiAllowed()) {
            throw new PaidCallBlocked($what, $this->reason ?? 'zero_api_budget');
        }
    }
}

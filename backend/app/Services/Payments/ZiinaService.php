<?php

namespace App\Services\Payments;

use App\Models\ProviderKey;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * Ziina (ziina.com) hosted checkout. The API token is set from the admin panel and stored
 * encrypted beside the language-model keys; it never leaves this server. Ziina creates one
 * payment at a time (no saved cards, no recurring charges), so each month of a plan is its
 * own payment, and a payment counts only after it has been read back from Ziina.
 */
class ZiinaService
{
    public const TOKEN = 'ziina';

    public const WEBHOOK_SECRET = 'ziina_webhook';

    public const MODE = 'ziina_mode';

    public function token(): ?string
    {
        return $this->stored(self::TOKEN) ?? (filled(config('najem_orchestrator.ziina.token')) ? (string) config('najem_orchestrator.ziina.token') : null);
    }

    public function configured(): bool
    {
        return $this->token() !== null;
    }

    /** Test payments move no money. On until an administrator switches to live. */
    public function testMode(): bool
    {
        return $this->stored(self::MODE) !== 'live';
    }

    public function status(): array
    {
        $row = $this->row(self::TOKEN);

        return [
            'configured' => $this->configured(),
            'source' => $row ? 'admin' : ($this->configured() ? 'env' : 'none'),
            'last4' => $row?->last4,
            'updated_by' => $row?->updated_by,
            'test' => $this->testMode(),
            'webhook' => $this->stored(self::WEBHOOK_SECRET) !== null,
        ];
    }

    /** @return array{id: string, status: string, amount: int, currency_code: string, redirect_url?: string}|null */
    public function createIntent(int $amountFils, string $message, string $successUrl, string $cancelUrl, string $failureUrl): ?array
    {
        return $this->intent(fn (PendingRequest $http) => $http->post('payment_intent', [
            'amount' => $amountFils,
            'currency_code' => 'AED',
            'message' => $message,
            'success_url' => $successUrl,
            'cancel_url' => $cancelUrl,
            'failure_url' => $failureUrl,
            'test' => $this->testMode(),
        ]));
    }

    public function getIntent(string $id): ?array
    {
        if (! preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id)) {
            return null;
        }

        return $this->intent(fn (PendingRequest $http) => $http->get("payment_intent/{$id}"));
    }

    /** Points Ziina's payment notifications at this site. Also proves the token works. */
    public function registerWebhook(string $token, string $url, string $secret): bool
    {
        try {
            return $this->http($token)->post('webhook', ['url' => $url, 'secret' => $secret])->successful();
        } catch (Throwable) {
            return false;
        }
    }

    /** Ziina signs the raw webhook body: hex HMAC-SHA256 with the registered secret. */
    public function validSignature(string $rawBody, ?string $signature): bool
    {
        $secret = $this->stored(self::WEBHOOK_SECRET);

        return $secret !== null && filled($signature)
            && hash_equals(hash_hmac('sha256', $rawBody, $secret), strtolower(trim((string) $signature)));
    }

    public function save(string $provider, string $value, ?string $by = null): void
    {
        ProviderKey::query()->updateOrCreate(['provider' => $provider], ['secret' => $value, 'last4' => substr($value, -4), 'updated_by' => $by]);
    }

    public function forget(): void
    {
        ProviderKey::query()->whereIn('provider', [self::TOKEN, self::WEBHOOK_SECRET, self::MODE])->delete();
    }

    private function intent(callable $send): ?array
    {
        if (! $this->configured()) {
            return null;
        }
        try {
            $response = $send($this->http((string) $this->token()));
            $data = $response->successful() ? $response->json() : null;
        } catch (Throwable) {
            return null;
        }

        return is_array($data) && is_string($data['id'] ?? null) && is_string($data['status'] ?? null) && is_numeric($data['amount'] ?? null)
            ? ['amount' => (int) $data['amount']] + $data
            : null;
    }

    private function http(string $token): PendingRequest
    {
        return Http::baseUrl(rtrim((string) config('najem_orchestrator.ziina.base_url'), '/'))->withToken($token)->acceptJson()->asJson()->timeout(20);
    }

    private function row(string $provider): ?ProviderKey
    {
        try {
            return ProviderKey::query()->where('provider', $provider)->first();
        } catch (Throwable) {
            return null; // table not migrated yet
        }
    }

    private function stored(string $provider): ?string
    {
        try {
            $value = $this->row($provider)?->secret;
        } catch (Throwable) {
            $value = null; // APP_KEY changed: treat as not set
        }

        return filled($value) ? (string) $value : null;
    }
}

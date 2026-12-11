<?php

namespace App\Services;

use App\Models\User;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Posts a run's result to the address an account chose, signed with that account's secret:
 * X-Najem-Signature: sha256=HMAC(secret, timestamp + "." + body).
 *
 * Only https addresses on public IP addresses are called, the address is pinned to the IP that was
 * checked (no DNS rebinding), and redirects are not followed.
 */
class ResultWebhook
{
    /** Checks an address an account typed. Returns an Arabic reason, or null when it can be used. */
    public function problem(string $url): ?string
    {
        $parts = parse_url($url);
        if (! is_array($parts) || ($parts['scheme'] ?? '') !== 'https' || empty($parts['host'])) {
            return 'يجب أن يبدأ الرابط بـ https://';
        }
        if (isset($parts['user']) || isset($parts['pass'])) {
            return 'لا تضع اسم مستخدم أو كلمة مرور داخل الرابط.';
        }
        if ($this->publicAddress($parts['host']) === null) {
            return 'هذا الرابط لا يشير إلى خادم عام على الإنترنت.';
        }

        return null;
    }

    /** @return 'sent'|'failed'|'missing' */
    public function deliver(?User $owner, string $event, array $payload): string
    {
        $url = $owner?->najem_webhook_url;
        $secret = $this->secretOf($owner);
        if (! $url || ! $secret) {
            return 'missing';
        }

        return $this->post($url, $secret, $event, $payload) ? 'sent' : 'failed';
    }

    public function secretOf(?User $owner): ?string
    {
        if (! $owner?->najem_webhook_secret) {
            return null;
        }
        try {
            return decrypt($owner->najem_webhook_secret);
        } catch (Throwable) {
            return null;
        }
    }

    public function post(string $url, string $secret, string $event, array $payload): bool
    {
        $parts = parse_url($url);
        $host = is_array($parts) ? ($parts['host'] ?? '') : '';
        $ip = $host !== '' && ($parts['scheme'] ?? '') === 'https' ? $this->publicAddress($host) : null;
        if ($ip === null) {
            return false;
        }
        $port = (int) ($parts['port'] ?? 443);
        $body = json_encode(['event' => $event, 'sent_at' => now()->toIso8601String(), 'data' => $payload], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?: '{}';
        $timestamp = (string) time();

        try {
            $response = Http::withOptions([
                'allow_redirects' => false,
                'curl' => [CURLOPT_RESOLVE => ["{$host}:{$port}:".(str_contains($ip, ':') ? "[{$ip}]" : $ip)]],
            ])
                ->timeout(8)
                ->withHeaders([
                    'User-Agent' => 'Najem-Webhooks/1.0',
                    'X-Najem-Event' => $event,
                    'X-Najem-Timestamp' => $timestamp,
                    'X-Najem-Signature' => 'sha256='.hash_hmac('sha256', $timestamp.'.'.$body, $secret),
                ])
                ->withBody($body, 'application/json')
                ->post($url);

            return $response->successful();
        } catch (Throwable $e) {
            Log::info('najem.webhook.failed', ['host' => $host, 'error' => class_basename($e)]);

            return false;
        }
    }

    /** The host's first address when every address it resolves to is public; otherwise null. */
    private function publicAddress(string $host): ?string
    {
        $host = trim($host, '[]');
        $ips = filter_var($host, FILTER_VALIDATE_IP) ? [$host] : $this->resolve($host);
        if ($ips === []) {
            return null;
        }
        foreach ($ips as $ip) {
            if (! filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                return null;
            }
        }

        return $ips[0];
    }

    /** @return list<string> */
    protected function resolve(string $host): array
    {
        $ips = [];
        foreach (@dns_get_record($host, DNS_A | DNS_AAAA) ?: [] as $record) {
            $ips[] = $record['ip'] ?? $record['ipv6'] ?? null;
        }

        return array_values(array_filter($ips));
    }
}

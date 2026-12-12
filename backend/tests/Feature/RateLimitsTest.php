<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;
use Illuminate\Foundation\Testing\RefreshDatabase;

/**
 * Every call reaches the API from the BFF's one address, so a limit keyed on the caller's IP would
 * be shared by the whole site. These check that each limit counts per account, or per person's own
 * address when there is no account yet.
 */
class RateLimitsTest extends TestCase
{
    use RefreshDatabase;

    private function key(string $limiter, array $input = [], ?string $clientIp = null): string
    {
        $request = Request::create('/api/v1/x', 'POST', $input, server: $clientIp ? ['HTTP_X_NAJEM_CLIENT_IP' => $clientIp] : []);
        $limit = RateLimiter::limiter($limiter)($request);

        return $limit instanceof Limit ? $limit->key : $limit[0]->key;
    }

    public function test_each_limit_counts_per_account_or_per_visitor_address(): void
    {
        foreach (['api', 'chat', 'uploads', 'invoices', 'media', 'connect-callback', 'weekly-report-send'] as $name) {
            $this->assertNotSame($this->key($name, ['user_id' => 1]), $this->key($name, ['user_id' => 2]), $name);
            // No account: the visitor's own address, not the BFF's.
            $this->assertNotSame($this->key($name, [], '203.0.113.5'), $this->key($name, [], '198.51.100.7'), $name);
            $this->assertStringContainsString('203.0.113.5', $this->key($name, [], '203.0.113.5'));
            // An account is counted as itself, wherever it calls from.
            $this->assertSame($this->key($name, ['user_id' => 1], '203.0.113.5'), $this->key($name, ['user_id' => 1], '198.51.100.7'), $name);
        }
    }

    public function test_one_account_using_up_the_general_limit_does_not_block_another(): void
    {
        [$a, $b] = User::factory()->count(2)->create();
        for ($i = 0; $i < 60; $i++) {
            $this->getJson('/api/v1/account?user_id='.$a->id)->assertOk();
        }
        $this->getJson('/api/v1/account?user_id='.$a->id)->assertStatus(429);
        $this->getJson('/api/v1/account?user_id='.$b->id)->assertOk();
    }

    public function test_sign_in_is_limited_per_address_and_email(): void
    {
        $tries = fn (string $ip, string $email) => $this->withHeader('X-Najem-Client-Ip', $ip)
            ->postJson('/api/v1/auth/login', ['email' => $email, 'password' => 'wrong-password-1']);
        for ($i = 0; $i < 20; $i++) {
            $this->assertNotSame(429, $tries('203.0.113.5', 'owner@laloca.test')->status());
        }
        $this->assertSame(429, $tries('203.0.113.5', 'owner@laloca.test')->status());
        // Another person, or the same person signing in to another account, is not blocked.
        $this->assertNotSame(429, $tries('198.51.100.7', 'owner@laloca.test')->status());
        $this->assertNotSame(429, $tries('203.0.113.5', 'Other@Laloca.test')->status());
        // Sign-up has no email key: per address only.
        $this->assertSame('auth:203.0.113.5', $this->key('auth', ['email' => 'x@y.z'], '203.0.113.5'));
    }
}

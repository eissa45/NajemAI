<?php

namespace Tests\Feature;

use App\Models\NajemApiKey;
use App\Models\User;
use App\Services\ResultWebhook;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ConnectApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Name resolution is faked: hooks.example.com is public, intranet.example.com is private.
        $this->app->instance(ResultWebhook::class, new class extends ResultWebhook
        {
            protected function resolve(string $host): array
            {
                return match ($host) {
                    'hooks.example.com' => ['93.184.216.34'],
                    'intranet.example.com' => ['10.0.0.8'],
                    default => [],
                };
            }
        });
        config([
            'najem_llm.order' => ['anthropic'],
            'najem_llm.providers.anthropic.key' => 'test-key',
            'najem_llm.providers.openai.key' => null,
            'najem_llm.providers.gemini.key' => null,
            'najem_llm.providers.openrouter.key' => null,
            'najem_orchestrator.whatsapp.token' => null,
        ]);
    }

    public function test_keys_are_shown_once_resolve_to_their_owner_and_can_be_revoked(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();

        $created = $this->postJson('/api/v1/account/connect/keys', ['user_id' => $owner->id, 'name' => 'تطبيق Claude'])->assertCreated();
        $key = $created->json('key');
        $this->assertMatchesRegularExpression('/^nj_[A-Za-z0-9]{40}$/', $key);
        $this->assertSame(substr($key, 0, 9), $created->json('record.prefix'));
        // Only the hash is stored.
        $this->assertSame(0, NajemApiKey::query()->where('key_hash', $key)->count());
        $this->assertSame(1, NajemApiKey::query()->where('key_hash', hash('sha256', $key))->count());

        $this->getJson("/api/v1/account/connect?user_id={$owner->id}")->assertOk()->assertJsonCount(1, 'keys')->assertJsonMissing(['key' => $key]);
        $this->getJson("/api/v1/account/connect?user_id={$other->id}")->assertOk()->assertJsonCount(0, 'keys');

        $this->postJson('/api/v1/connect/resolve', ['key' => $key])->assertOk()->assertJsonPath('user_id', $owner->id)->assertJsonPath('admin', false);
        $this->postJson('/api/v1/connect/resolve', ['key' => 'nj_'.str_repeat('a', 40)])->assertUnauthorized();
        $this->postJson('/api/v1/connect/resolve', ['key' => ''])->assertUnauthorized();

        $id = $created->json('record.id');
        $this->deleteJson("/api/v1/account/connect/keys/{$id}?user_id={$other->id}")->assertNotFound();
        $this->deleteJson("/api/v1/account/connect/keys/{$id}?user_id={$owner->id}")->assertOk()->assertJsonCount(0, 'keys');
        $this->postJson('/api/v1/connect/resolve', ['key' => $key])->assertUnauthorized();
    }

    public function test_an_account_holds_at_most_ten_active_keys(): void
    {
        $owner = User::factory()->create();
        for ($i = 0; $i < NajemApiKey::MAX_ACTIVE; $i++) {
            NajemApiKey::issue($owner->id, "k{$i}");
        }
        $this->postJson('/api/v1/account/connect/keys', ['user_id' => $owner->id, 'name' => 'زائد'])->assertStatus(422);
    }

    public function test_the_receiving_address_must_be_public_https_and_gets_a_signed_test(): void
    {
        $owner = User::factory()->create();
        foreach (['http://hooks.example.com/najem', 'https://intranet.example.com/x', 'https://127.0.0.1/x', 'https://user:pw@hooks.example.com/x', 'https://unknown.invalid/x'] as $bad) {
            $this->putJson('/api/v1/account/connect/webhook', ['user_id' => $owner->id, 'url' => $bad])->assertStatus(422);
        }

        $saved = $this->putJson('/api/v1/account/connect/webhook', ['user_id' => $owner->id, 'url' => 'https://hooks.example.com/najem'])->assertOk();
        $secret = $saved->json('secret');
        $this->assertStringStartsWith('whsec_', $secret);
        $saved->assertJsonPath('state.webhook.url', 'https://hooks.example.com/najem')->assertJsonPath('state.webhook.has_secret', true);
        // Saving again keeps the secret and does not show it again.
        $this->putJson('/api/v1/account/connect/webhook', ['user_id' => $owner->id, 'url' => 'https://hooks.example.com/najem'])->assertOk()->assertJsonPath('secret', null);

        Http::fake(['hooks.example.com/*' => Http::response(['ok' => true])]);
        $this->postJson('/api/v1/account/connect/webhook/test', ['user_id' => $owner->id])->assertOk()->assertJsonPath('status', 'sent');
        Http::assertSent(function (HttpRequest $request) use ($secret) {
            $timestamp = $request->header('X-Najem-Timestamp')[0];

            return $request->url() === 'https://hooks.example.com/najem'
                && $request->header('X-Najem-Event')[0] === 'najem.test'
                && $request->header('X-Najem-Signature')[0] === 'sha256='.hash_hmac('sha256', $timestamp.'.'.$request->body(), $secret);
        });

        $this->putJson('/api/v1/account/connect/webhook', ['user_id' => $owner->id, 'url' => null])->assertOk()->assertJsonPath('state.webhook.url', null);
        $this->postJson('/api/v1/account/connect/webhook/test', ['user_id' => $owner->id])->assertOk()->assertJsonPath('status', 'missing');
    }

    public function test_a_finished_run_is_posted_to_the_owners_address(): void
    {
        $owner = User::factory()->create();
        $this->putJson('/api/v1/account/connect/webhook', ['user_id' => $owner->id, 'url' => 'https://hooks.example.com/runs'])->assertOk();
        Http::fake([
            'api.anthropic.com/*' => Http::response(['content' => [['type' => 'text', 'text' => 'تقرير التشغيل']], 'stop_reason' => 'end_turn']),
            'hooks.example.com/*' => Http::response(['ok' => true]),
        ]);
        $id = $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => 'تدقيق فواتير الموردين ومطابقة أوامر الشراء', 'user_id' => $owner->id])
            ->assertCreated()->json('workflow_id');

        $this->postJson("/api/v1/workflows/{$id}/run", ['user_id' => $owner->id])->assertCreated()->assertJsonPath('run.notified.webhook', 'sent');
        Http::assertSent(fn (HttpRequest $request) => $request->url() === 'https://hooks.example.com/runs'
            && $request['event'] === 'run.finished'
            && $request['data']['workflow']['id'] === $id
            && str_contains($request['data']['run']['output'], 'تقرير التشغيل'));
    }
}

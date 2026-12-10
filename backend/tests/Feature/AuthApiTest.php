<?php

namespace Tests\Feature;

use App\Models\ProviderKey;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AuthApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_new_account_is_a_user_and_can_sign_in(): void
    {
        $this->postJson('/api/v1/auth/register', ['name' => 'سارة', 'email' => 'Sara@Example.com', 'password' => 'long-enough-pass'])
            ->assertCreated()
            ->assertJsonPath('user.email', 'sara@example.com')
            ->assertJsonPath('user.role', 'user');

        $this->postJson('/api/v1/auth/login', ['email' => 'sara@example.com', 'password' => 'long-enough-pass'])
            ->assertOk()->assertJsonPath('user.name', 'سارة');
        $this->postJson('/api/v1/auth/login', ['email' => 'sara@example.com', 'password' => 'wrong-password'])
            ->assertUnauthorized();
        $this->postJson('/api/v1/auth/register', ['name' => 'x', 'email' => 'sara@example.com', 'password' => 'long-enough-pass'])
            ->assertStatus(409);
    }

    public function test_public_sign_up_cannot_create_a_najemai_account(): void
    {
        $this->postJson('/api/v1/auth/register', ['name' => 'x', 'email' => 'boss@najemai.ae', 'password' => 'long-enough-pass'])
            ->assertStatus(422);
        $this->assertDatabaseMissing('users', ['email' => 'boss@najemai.ae']);
    }

    public function test_google_makes_an_admin_only_for_the_najemai_workspace(): void
    {
        $google = fn (array $over) => $this->postJson('/api/v1/auth/google', array_merge(
            ['sub' => 'g-1', 'email' => 'ops@najemai.ae', 'email_verified' => true, 'name' => 'Ops', 'hd' => 'najemai.ae'],
            $over,
        ));

        $google([])->assertOk()->assertJsonPath('user.role', 'admin');
        // The same address without the Workspace claim is not trusted as an administrator.
        $google(['sub' => 'g-2', 'email' => 'other@najemai.ae', 'hd' => null])->assertOk()->assertJsonPath('user.role', 'user');
        $google(['sub' => 'g-3', 'email' => 'a@gmail.com', 'hd' => null])->assertOk()->assertJsonPath('user.role', 'user');
        $google(['sub' => 'g-4', 'email' => 'b@gmail.com', 'email_verified' => false])->assertStatus(422);
    }

    public function test_google_sign_in_ends_a_password_set_before_the_address_was_verified(): void
    {
        // Someone registers an address that is not theirs.
        $this->postJson('/api/v1/auth/register', ['name' => 'x', 'email' => 'owner@example.com', 'password' => 'squatter-password'])
            ->assertCreated();

        // The address's real owner signs in with Google and gets the same account.
        $this->postJson('/api/v1/auth/google', ['sub' => 'g-owner', 'email' => 'owner@example.com', 'email_verified' => true, 'name' => 'Owner'])
            ->assertOk()->assertJsonPath('user.email', 'owner@example.com');

        $this->postJson('/api/v1/auth/login', ['email' => 'owner@example.com', 'password' => 'squatter-password'])
            ->assertUnauthorized();
    }

    public function test_google_keeps_the_password_of_an_already_verified_account(): void
    {
        $this->artisan('najem:admin', ['email' => 'chief@najemai.ae'])
            ->expectsQuestion('Password (at least 12 characters)', 'a-very-long-password')
            ->assertSuccessful();
        $this->postJson('/api/v1/auth/google', ['sub' => 'g-chief', 'email' => 'chief@najemai.ae', 'email_verified' => true, 'hd' => 'najemai.ae'])
            ->assertOk();

        $this->postJson('/api/v1/auth/login', ['email' => 'chief@najemai.ae', 'password' => 'a-very-long-password'])
            ->assertOk();
    }

    public function test_najem_admin_command_only_accepts_the_domain(): void
    {
        $this->artisan('najem:admin', ['email' => 'x@gmail.com'])->assertFailed();
        $this->artisan('najem:admin', ['email' => 'chief@najemai.ae'])
            ->expectsQuestion('Password (at least 12 characters)', 'a-very-long-password')
            ->assertSuccessful();
        $this->postJson('/api/v1/auth/login', ['email' => 'chief@najemai.ae', 'password' => 'a-very-long-password'])
            ->assertOk()->assertJsonPath('user.role', 'admin');
    }

    public function test_provider_keys_are_stored_encrypted_and_never_returned(): void
    {
        config(['najem_llm.providers.anthropic.key' => null, 'najem_llm.providers.openai.key' => 'env-openai-key-1234567890']);
        $secret = 'sk-ant-test-0123456789abcdefWXYZ';

        $this->putJson('/api/v1/admin/provider-keys/anthropic', ['key' => $secret, 'by' => 'ops@najemai.ae'])
            ->assertOk()
            ->assertJsonPath('data.0.source', 'admin')
            ->assertJsonPath('data.0.last4', 'WXYZ')
            ->assertJsonPath('data.1.source', 'env')
            ->assertJsonPath('data.2.source', 'none')
            ->assertDontSee($secret);

        $this->assertStringNotContainsString($secret, (string) DB::table('provider_keys')->value('secret'));
        $this->assertSame($secret, ProviderKey::secretFor('anthropic'));

        // The chat gateway uses the panel's key.
        Http::fake(['api.anthropic.com/*' => Http::response(['content' => [['type' => 'text', 'text' => 'مرحبا']], 'stop_reason' => 'end_turn'])]);
        $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'سلام']], 'depth' => 'low', 'mode' => 'chat', 'provider' => 'anthropic'])->assertOk();
        Http::assertSent(fn (Request $request) => $request->hasHeader('x-api-key', $secret));

        $this->deleteJson('/api/v1/admin/provider-keys/anthropic')->assertOk()->assertJsonPath('data.0.source', 'none');
        $this->putJson('/api/v1/admin/provider-keys/nope', ['key' => $secret])->assertNotFound();
        $this->putJson('/api/v1/admin/provider-keys/gemini', ['key' => 'short'])->assertStatus(422);
        $this->assertSame(0, User::query()->count());
    }
}

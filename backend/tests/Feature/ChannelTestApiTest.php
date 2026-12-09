<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class ChannelTestApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_email_goes_to_the_contact_email_and_other_channels_are_reported(): void
    {
        config(['mail.default' => 'sendmail']);
        Mail::fake();
        $user = User::factory()->create(['email' => 'login@example.com']);
        $user->forceFill(['najem_contact_email' => 'ops@example.com', 'najem_phone' => '+971501234567', 'najem_telegram' => null])->save();

        $this->postJson('/api/v1/account/channels/test', ['user_id' => $user->id])
            ->assertOk()
            ->assertJsonPath('channels.0.channel', 'email')
            ->assertJsonPath('channels.0.status', 'sent')
            ->assertJsonPath('channels.0.target', 'op•@example.com')
            ->assertJsonPath('channels.1.status', 'unavailable')
            ->assertJsonPath('channels.1.target', '+971••••••567')
            ->assertJsonPath('channels.2.status', 'missing');
    }

    public function test_email_falls_back_to_the_sign_in_address(): void
    {
        config(['mail.default' => 'sendmail']);
        Mail::fake();
        $user = User::factory()->create(['email' => 'someone@example.com']);

        $this->postJson('/api/v1/account/channels/test', ['user_id' => $user->id])
            ->assertOk()->assertJsonPath('channels.0.status', 'sent')->assertJsonPath('channels.0.target', 'so•••••@example.com');
    }

    public function test_nothing_is_sent_while_the_server_only_logs_mail(): void
    {
        config(['mail.default' => 'log']);
        $user = User::factory()->create();

        $this->postJson('/api/v1/account/channels/test', ['user_id' => $user->id])
            ->assertOk()->assertJsonPath('channels.0.status', 'unavailable');
    }

    public function test_an_account_can_run_the_test_three_times_in_ten_minutes(): void
    {
        config(['mail.default' => 'log']);
        $user = User::factory()->create();

        foreach (range(1, 3) as $run) {
            $this->postJson('/api/v1/account/channels/test', ['user_id' => $user->id])->assertOk();
        }
        $this->postJson('/api/v1/account/channels/test', ['user_id' => $user->id])->assertStatus(429);
    }
}

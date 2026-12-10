<?php

namespace Tests\Feature;

use App\Models\NajemPayment;
use App\Models\NajemPlan;
use App\Models\ProviderKey;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as ZiinaRequest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PaymentApiTest extends TestCase
{
    use RefreshDatabase;

    private const TOKEN = 'ziina-test-token-000000000000';

    private const BACK = 'https://najemai.ae/ar/account';

    /** @var array<string, array{status: string, amount: int}> what the stand-in Ziina knows */
    private array $intents = [];

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('najem_orchestrator.ziina', ['base_url' => 'https://ziina.test/api', 'token' => null]);
        Http::fake(function (ZiinaRequest $request) {
            if ($request->header('Authorization')[0] !== 'Bearer '.self::TOKEN) {
                return Http::response([], 401);
            }
            $path = parse_url($request->url(), PHP_URL_PATH);
            if ($path === '/api/webhook') {
                return Http::response(['success' => true]);
            }
            if ($path === '/api/payment_intent') {
                $id = 'pi-'.(count($this->intents) + 1);
                $this->intents[$id] = ['status' => 'requires_payment_instrument', 'amount' => $request['amount']];

                return Http::response(['id' => $id, 'currency_code' => 'AED', 'redirect_url' => "https://pay.ziina.test/{$id}"] + $this->intents[$id], 201);
            }
            $id = basename($path);

            return isset($this->intents[$id]) ? Http::response(['id' => $id, 'currency_code' => 'AED'] + $this->intents[$id]) : Http::response([], 404);
        });
    }

    private function connect(): void
    {
        $this->putJson('/api/v1/admin/payment-gateway', ['token' => self::TOKEN, 'webhook_url' => 'https://najemai.ae/api/payments/ziina', 'by' => 'admin@najemai.ae'])
            ->assertOk()->assertJsonPath('configured', true)->assertJsonPath('last4', '0000')->assertJsonPath('test', true)->assertJsonPath('webhook', true);
    }

    public function test_the_gateway_is_off_until_ziina_accepts_a_token(): void
    {
        $user = User::factory()->create();
        $plan = NajemPlan::query()->where('slug', 'starter')->firstOrFail();
        $checkout = ['user_id' => $user->id, 'plan_id' => $plan->id, 'return_url' => self::BACK];

        $this->getJson('/api/v1/admin/payment-gateway')->assertOk()->assertJsonPath('configured', false);
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('payments_enabled', false);
        $this->postJson('/api/v1/account/checkout', $checkout)->assertStatus(503);

        $this->putJson('/api/v1/admin/payment-gateway', ['token' => 'a-token-ziina-does-not-know', 'webhook_url' => 'https://najemai.ae/api/payments/ziina'])->assertStatus(422);
        $this->assertSame(0, ProviderKey::count());

        $this->connect();
        // The token is stored encrypted and never returned.
        $this->assertStringNotContainsString(self::TOKEN, (string) ProviderKey::query()->where('provider', 'ziina')->getQuery()->value('secret'));
        $this->assertStringNotContainsString(self::TOKEN, $this->getJson('/api/v1/admin/payment-gateway')->getContent());
        $this->assertStringNotContainsString('ziina', $this->getJson('/api/v1/admin/provider-keys')->getContent());
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('payments_enabled', true);

        $this->putJson('/api/v1/admin/payment-gateway', ['test' => false])->assertOk()->assertJsonPath('test', false);
        $this->postJson('/api/v1/account/checkout', $checkout)->assertCreated();
        $this->assertFalse(NajemPayment::sole()->test);

        $this->deleteJson('/api/v1/admin/payment-gateway')->assertOk()->assertJsonPath('configured', false);
    }

    public function test_a_completed_payment_turns_the_plan_on_for_a_month_once(): void
    {
        Carbon::setTestNow('2026-12-10 09:00:00');
        $this->connect();
        $user = User::factory()->create();
        $plan = NajemPlan::query()->where('slug', 'business')->firstOrFail();
        $checkout = ['user_id' => $user->id, 'plan_id' => $plan->id, 'return_url' => self::BACK];

        $this->postJson('/api/v1/account/checkout', $checkout)->assertCreated()->assertJsonPath('url', 'https://pay.ziina.test/pi-1');
        $payment = NajemPayment::sole();
        $this->assertSame([50000, 2500, 52500, true], [$payment->amount_fils, $payment->vat_fils, $payment->total_fils, $payment->test]);
        $this->assertSame(52500, $this->intents['pi-1']['amount']);
        Http::assertSent(fn (ZiinaRequest $r) => str_ends_with($r->url(), '/payment_intent') && $r['success_url'] === self::BACK."?paid={$payment->id}#plan" && $r['test'] === true);

        // Not paid yet: nothing changes. Another account cannot confirm it.
        $this->postJson("/api/v1/payments/{$payment->id}/confirm", ['user_id' => $user->id])->assertOk()->assertJsonPath('status', 'pending');
        $this->postJson("/api/v1/payments/{$payment->id}/confirm", ['user_id' => $user->id + 1])->assertNotFound();

        $this->intents['pi-1']['status'] = 'completed';
        $this->postJson("/api/v1/payments/{$payment->id}/confirm", ['user_id' => $user->id])
            ->assertOk()->assertJsonPath('status', 'completed')->assertJsonPath('paid_until', '2027-01-10');
        $this->postJson("/api/v1/payments/{$payment->id}/confirm", ['user_id' => $user->id])->assertOk();
        $this->getJson("/api/v1/account?user_id={$user->id}")
            ->assertJsonPath('plan.slug', 'business')->assertJsonPath('paid_until', '2027-01-10')->assertJsonPath('plan_active', true);

        // Renewing early adds the month to the end; this time the webhook brings the news.
        $this->postJson('/api/v1/account/checkout', $checkout)->assertCreated();
        $this->intents['pi-2']['status'] = 'completed';
        $body = json_encode(['event' => 'payment_intent.status.updated', 'data' => ['id' => 'pi-2', 'status' => 'completed']]);
        $secret = ProviderKey::query()->where('provider', 'ziina_webhook')->sole()->secret;
        $this->postJson('/api/v1/payments/ziina/webhook', ['body' => $body, 'signature' => 'bad'])->assertStatus(403);
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('paid_until', '2027-01-10');
        $this->postJson('/api/v1/payments/ziina/webhook', ['body' => $body, 'signature' => hash_hmac('sha256', $body, $secret)])->assertOk();
        $this->postJson('/api/v1/payments/ziina/webhook', ['body' => $body, 'signature' => hash_hmac('sha256', $body, $secret)])->assertOk();
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('paid_until', '2027-02-10');

        $this->assertCount(2, $this->getJson("/api/v1/account/payments?user_id={$user->id}")->json('data'));
        $this->getJson('/api/v1/admin/payments')->assertOk()->assertJsonPath('total', 2)->assertJsonPath('data.0.user_email', $user->email);
    }

    public function test_a_webhook_that_claims_success_is_not_believed(): void
    {
        $this->connect();
        $user = User::factory()->create();
        $plan = NajemPlan::query()->where('slug', 'starter')->firstOrFail();
        $this->postJson('/api/v1/account/checkout', ['user_id' => $user->id, 'plan_id' => $plan->id, 'return_url' => self::BACK])->assertCreated();
        $secret = ProviderKey::query()->where('provider', 'ziina_webhook')->sole()->secret;

        // Signed, says completed, but Ziina itself still shows the payment as unpaid.
        $body = json_encode(['event' => 'payment_intent.status.updated', 'data' => ['id' => 'pi-1', 'status' => 'completed', 'amount' => 21000]]);
        $this->postJson('/api/v1/payments/ziina/webhook', ['body' => $body, 'signature' => hash_hmac('sha256', $body, $secret)])->assertOk();
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('plan', null);

        // Completed at Ziina, but for less than the plan costs.
        $this->intents['pi-1'] = ['status' => 'completed', 'amount' => 100];
        $this->postJson('/api/v1/payments/'.NajemPayment::sole()->id.'/confirm', ['user_id' => $user->id])->assertOk()->assertJsonPath('status', 'failed');
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('plan', null);
        $this->assertCount(0, $this->getJson("/api/v1/account/payments?user_id={$user->id}")->json('data'));
    }

    public function test_a_test_payment_does_not_turn_a_plan_on_once_the_gateway_is_live(): void
    {
        $this->connect();
        $user = User::factory()->create();
        $plan = NajemPlan::query()->where('slug', 'starter')->firstOrFail();
        // Started while the gateway was in test mode, paid with a test card after it went live.
        $this->postJson('/api/v1/account/checkout', ['user_id' => $user->id, 'plan_id' => $plan->id, 'return_url' => self::BACK])->assertCreated();
        $this->assertTrue(NajemPayment::sole()->test);
        $this->putJson('/api/v1/admin/payment-gateway', ['test' => false])->assertOk()->assertJsonPath('test', false);

        $this->intents['pi-1']['status'] = 'completed';
        $this->postJson('/api/v1/payments/'.NajemPayment::sole()->id.'/confirm', ['user_id' => $user->id])
            ->assertOk()->assertJsonPath('status', 'failed');
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('plan', null);
    }
}

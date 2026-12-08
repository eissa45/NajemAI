<?php

namespace Tests\Feature;

use App\Models\AutomationWorkflow;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AccountApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_workflows_belong_to_their_owner_and_can_be_edited_and_deleted(): void
    {
        $owner = User::factory()->create();
        // A plan that includes the local legal model, so the workflow can become a legal one below.
        $owner->forceFill(['najem_plan_id' => DB::table('najem_plans')->where('slug', 'business')->value('id'), 'najem_plan_until' => now()->addMonth()->toDateString()])->save();
        $other = User::factory()->create();
        $id = $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => 'تدقيق فواتير الموردين ومطابقة أوامر الشراء', 'user_id' => $owner->id])
            ->assertCreated()->json('workflow_id');
        $orphan = $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => 'تدقيق عقود الموردين'])->json('workflow_id');

        $this->getJson("/api/v1/workflows?user_id={$owner->id}")->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', $id);
        $this->getJson("/api/v1/workflows?user_id={$other->id}")->assertOk()->assertJsonPath('total', 0);
        // Workflows without an owner stay with administrators.
        $this->getJson("/api/v1/workflows?user_id={$other->id}&admin=1")->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.id', $orphan);

        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $other->id, 'name' => 'x'])->assertNotFound();
        $this->deleteJson("/api/v1/workflows/{$id}?user_id={$other->id}")->assertNotFound();

        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $owner->id, 'name' => ' فواتير الموردين ', 'threshold_aed' => 20000])
            ->assertOk()->assertJsonPath('name', 'فواتير الموردين')->assertJsonPath('threshold_aed', 20000);
        $this->assertSame(20000, AutomationWorkflow::find($id)->dag['stages'][3]['config']['threshold_aed']);

        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $owner->id, 'prompt' => 'صياغة صحيفة دعوى للمحكمة التجارية'])
            ->assertOk()->assertJsonPath('legal_context', true)->assertJsonPath('threshold_aed', 20000);

        $this->deleteJson("/api/v1/workflows/{$id}?user_id={$owner->id}")->assertOk();
        $this->assertNull(AutomationWorkflow::find($id));
    }

    public function test_three_plans_start_at_200_and_an_administrator_records_payment(): void
    {
        $plans = $this->getJson('/api/v1/plans')->assertOk()->json('plans');
        $this->assertSame([200, 500, 1200], array_column($plans, 'price_aed'));

        $user = User::factory()->create();
        $this->putJson('/api/v1/account/plan-request', ['user_id' => $user->id, 'plan_id' => $plans[1]['id']])
            ->assertOk()->assertJsonPath('requested_plan_id', $plans[1]['id'])->assertJsonPath('plan', null);
        $this->getJson('/api/v1/admin/accounts')->assertOk()->assertJsonPath('data.0.requested_plan_name', 'الأعمال');

        $until = now()->addMonth()->toDateString();
        $this->putJson("/api/v1/admin/accounts/{$user->id}/plan", ['plan_id' => $plans[1]['id'], 'paid_until' => $until])->assertOk();
        $this->getJson("/api/v1/account?user_id={$user->id}")
            ->assertOk()->assertJsonPath('plan.slug', 'business')->assertJsonPath('paid_until', $until)
            ->assertJsonPath('plan_active', true)->assertJsonPath('requested_plan_id', null);

        $this->putJson("/api/v1/admin/plans/{$plans[0]['id']}", ['price_aed' => 150])->assertStatus(422);
        $this->putJson("/api/v1/admin/plans/{$plans[2]['id']}", ['price_aed' => 1500, 'active' => false])->assertOk();
        $this->assertCount(2, $this->getJson('/api/v1/plans')->json('plans'));
        $this->assertCount(3, $this->getJson('/api/v1/admin/plans')->json('plans'));
    }

    public function test_contact_channels_are_validated_and_saved(): void
    {
        $user = User::factory()->create();
        $blank = ['user_id' => $user->id, 'phone' => null, 'telegram' => null, 'contact_email' => null, 'memory_url' => null];

        $this->putJson('/api/v1/account', ['phone' => '0501'] + $blank)->assertStatus(422);
        $this->putJson('/api/v1/account', ['memory_url' => 'http://example.com/x'] + $blank)->assertStatus(422);
        $this->putJson('/api/v1/account', [
            'phone' => '+971501234567', 'telegram' => 'najem_ai', 'contact_email' => 'Ops@Example.com', 'memory_url' => 'https://example.com/memory',
        ] + $blank)
            ->assertOk()->assertJsonPath('phone', '+971501234567')->assertJsonPath('telegram', '@najem_ai')
            ->assertJsonPath('contact_email', 'ops@example.com')->assertJsonPath('memory_url', 'https://example.com/memory');
        $this->putJson('/api/v1/account', $blank)->assertOk()->assertJsonPath('phone', null);
    }

    public function test_an_account_deletes_itself_with_its_workflows(): void
    {
        $user = User::factory()->create(['email' => 'someone@example.com']);
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => 'تدقيق فواتير الموردين', 'user_id' => $user->id])->assertCreated();

        $this->deleteJson('/api/v1/account', ['user_id' => $user->id, 'confirm_email' => 'wrong@example.com'])->assertStatus(422);
        $this->deleteJson('/api/v1/account', ['user_id' => $user->id, 'confirm_email' => 'Someone@example.com'])->assertOk();
        $this->assertNull(User::find($user->id));
        $this->assertSame(0, AutomationWorkflow::count());

        $admin = User::factory()->create(['email' => 'boss@najemai.ae']);
        $admin->forceFill(['role' => 'admin'])->save();
        $this->deleteJson('/api/v1/account', ['user_id' => $admin->id, 'confirm_email' => 'boss@najemai.ae'])->assertStatus(422);
        $this->assertNotNull(User::find($admin->id));
    }
}

<?php

namespace Tests\Feature;

use App\Models\AutomationRun;
use App\Models\AutomationWorkflow;
use App\Models\NajemApiKey;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** The acceptance list for approving runs through a personal key, on made-up data only. */
class RunApprovalsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'najem_llm.order' => ['anthropic'],
            'najem_llm.providers.anthropic.key' => 'test-key',
            'najem_llm.providers.openai.key' => null,
            'najem_llm.providers.gemini.key' => null,
            'najem_llm.providers.openrouter.key' => null,
            'najem_orchestrator.whatsapp.token' => null,
        ]);
        Http::fake(['api.anthropic.com/*' => Http::response(['content' => [['type' => 'text', 'text' => 'تقرير التشغيل']], 'stop_reason' => 'end_turn'])]);
    }

    /** @return array{0: NajemApiKey, 1: string} */
    private function key(User $user, string $access): array
    {
        $created = $this->postJson('/api/v1/account/connect/keys', ['user_id' => $user->id, 'name' => "مفتاح {$access}", 'access' => $access])->assertCreated();
        $this->assertSame($access, $created->json('record.access'));

        return [NajemApiKey::query()->findOrFail($created->json('record.id')), $created->json('key')];
    }

    private function workflow(User $user): int
    {
        $id = $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => 'تدقيق فواتير الموردين ومطابقة أوامر الشراء', 'user_id' => $user->id])
            ->assertCreated()->json('workflow_id');
        AutomationWorkflow::query()->whereKey($id)->update(['threshold_aed' => 1000]);

        return $id;
    }

    private function pendingRun(User $user, int $workflow, NajemApiKey $key, float $amount = 1050): int
    {
        return $this->postJson("/api/v1/workflows/{$workflow}/run", ['user_id' => $user->id, 'key_id' => $key->id, 'text' => 'فاتورة تجريبية', 'amount_aed' => $amount])
            ->assertCreated()->assertJsonPath('run.status', AutomationRun::PENDING_APPROVAL)->json('run.id');
    }

    public function test_a_run_above_the_limit_waits_and_is_decided_once(): void
    {
        $owner = User::factory()->create();
        [$approver] = $this->key($owner, 'approve');
        $workflow = $this->workflow($owner);

        // 1,000 + 5% VAT = 1,050, above the 1,000 limit.
        $first = $this->pendingRun($owner, $workflow, $approver);
        $this->postJson("/api/v1/workflows/{$workflow}/run", ['user_id' => $owner->id, 'amount_aed' => 900])->assertCreated()->assertJsonPath('run.status', 'completed');

        $listed = $this->getJson("/api/v1/approvals?user_id={$owner->id}&key_id={$approver->id}")->assertOk();
        $listed->assertJsonCount(1, 'approvals')
            ->assertJsonPath('approvals.0.approval_id', $first)
            ->assertJsonPath('approvals.0.amount_aed', 1050)
            ->assertJsonPath('approvals.0.currency', 'AED')
            ->assertJsonPath('approvals.0.status', 'pending');
        $this->assertStringContainsString('1,050.00', $listed->json('approvals.0.summary_ar'));
        $this->assertNotNull($listed->json('approvals.0.expires_at'));

        // Reject stops it; approving afterwards fails and changes nothing.
        $this->postJson("/api/v1/approvals/{$first}/reject", ['user_id' => $owner->id, 'key_id' => $approver->id, 'idempotency_key' => 'reject-0001', 'reason' => 'x', 'note' => 'مبلغ غير متوقع'])
            ->assertOk()->assertJsonPath('approval.status', 'rejected')->assertJsonPath('replayed', false);
        $this->postJson("/api/v1/approvals/{$first}/approve", ['user_id' => $owner->id, 'key_id' => $approver->id, 'idempotency_key' => 'approve-0001'])
            ->assertStatus(409)->assertJsonPath('status', 'rejected');
        $this->assertSame(AutomationRun::REJECTED, AutomationRun::query()->find($first)->status);

        // A second run: approved once, even when the same request is repeated.
        $second = $this->pendingRun($owner, $workflow, $approver);
        $body = ['user_id' => $owner->id, 'key_id' => $approver->id, 'idempotency_key' => 'approve-0002'];
        $this->postJson("/api/v1/approvals/{$second}/approve", $body)->assertOk()->assertJsonPath('approval.status', 'approved')->assertJsonPath('replayed', false);
        $this->postJson("/api/v1/approvals/{$second}/approve", $body)->assertOk()->assertJsonPath('approval.status', 'approved')->assertJsonPath('replayed', true);
        $this->postJson("/api/v1/approvals/{$second}/approve", [...$body, 'idempotency_key' => 'approve-0003'])->assertStatus(409);
        $this->postJson("/api/v1/approvals/{$second}/reject", $body)->assertStatus(409);

        $this->getJson("/api/v1/approvals?user_id={$owner->id}&key_id={$approver->id}")->assertOk()->assertJsonCount(0, 'approvals');

        // One audit row per decision: who, which key, amount, workflow.
        $audit = DB::table('najem_approval_audits')->orderBy('id')->get();
        $this->assertCount(2, $audit);
        $this->assertSame(['rejected', 'approved'], $audit->pluck('action')->all());
        $this->assertSame($owner->id, (int) $audit[1]->user_id);
        $this->assertSame($approver->id, (int) $audit[1]->api_key_id);
        $this->assertSame($workflow, (int) $audit[1]->workflow_id);
        $this->assertEquals(1050, (float) $audit[1]->amount_aed);
    }

    public function test_a_read_only_key_can_list_but_not_run_approve_or_reject(): void
    {
        $owner = User::factory()->create();
        [$approver] = $this->key($owner, 'approve');
        [$reader] = $this->key($owner, 'read');
        $workflow = $this->workflow($owner);
        $run = $this->pendingRun($owner, $workflow, $approver);

        $this->getJson("/api/v1/approvals?user_id={$owner->id}&key_id={$reader->id}")->assertOk()->assertJsonCount(1, 'approvals');
        $this->postJson("/api/v1/approvals/{$run}/approve", ['user_id' => $owner->id, 'key_id' => $reader->id, 'idempotency_key' => 'approve-r001'])->assertForbidden();
        $this->postJson("/api/v1/approvals/{$run}/reject", ['user_id' => $owner->id, 'key_id' => $reader->id, 'idempotency_key' => 'reject-r001'])->assertForbidden();
        $this->postJson("/api/v1/workflows/{$workflow}/run", ['user_id' => $owner->id, 'key_id' => $reader->id])->assertForbidden();

        // A key made before scopes existed may run, not approve.
        $legacy = NajemApiKey::query()->create(['user_id' => $owner->id, 'name' => 'قديم', 'prefix' => 'nj_legacy', 'key_hash' => str_repeat('a', 64)]);
        $this->assertSame('run', $legacy->access());
        $this->postJson("/api/v1/approvals/{$run}/approve", ['user_id' => $owner->id, 'key_id' => $legacy->id, 'idempotency_key' => 'approve-l001'])->assertForbidden();

        $this->assertSame(AutomationRun::PENDING_APPROVAL, AutomationRun::query()->find($run)->status);
        $this->assertSame(0, DB::table('najem_approval_audits')->count());
    }

    public function test_another_account_cannot_see_or_decide_and_a_revoked_key_stops_at_once(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        [$approver, $plain] = $this->key($owner, 'approve');
        [$stranger] = $this->key($other, 'approve');
        $workflow = $this->workflow($owner);
        $run = $this->pendingRun($owner, $workflow, $approver);

        $this->getJson("/api/v1/approvals?user_id={$other->id}&key_id={$stranger->id}")->assertOk()->assertJsonCount(0, 'approvals');
        $this->postJson("/api/v1/approvals/{$run}/approve", ['user_id' => $other->id, 'key_id' => $stranger->id, 'idempotency_key' => 'approve-x001'])
            ->assertNotFound()->assertJsonMissing(['amount_aed' => 1050]);
        // A key used under another account's id is not accepted.
        $this->postJson("/api/v1/approvals/{$run}/approve", ['user_id' => $other->id, 'key_id' => $approver->id, 'idempotency_key' => 'approve-x002'])->assertUnauthorized();
        $this->postJson("/api/v1/workflows/{$workflow}/run", ['user_id' => $other->id, 'key_id' => $stranger->id])->assertNotFound();

        $this->deleteJson("/api/v1/account/connect/keys/{$approver->id}?user_id={$owner->id}")->assertOk();
        $this->postJson('/api/v1/connect/resolve', ['key' => $plain])->assertUnauthorized();
        $this->getJson("/api/v1/approvals?user_id={$owner->id}&key_id={$approver->id}")->assertUnauthorized();
        $this->postJson("/api/v1/approvals/{$run}/approve", ['user_id' => $owner->id, 'key_id' => $approver->id, 'idempotency_key' => 'approve-x003'])->assertUnauthorized();
        $this->assertSame(AutomationRun::PENDING_APPROVAL, AutomationRun::query()->find($run)->status);
    }

    public function test_resolve_reports_the_keys_scopes_and_an_expired_request_cannot_be_decided(): void
    {
        $owner = User::factory()->create();
        [$approver, $plain] = $this->key($owner, 'approve');
        $this->postJson('/api/v1/connect/resolve', ['key' => $plain])->assertOk()
            ->assertJsonPath('key_id', $approver->id)
            ->assertJsonPath('scopes', NajemApiKey::ACCESS['approve']);

        $workflow = $this->workflow($owner);
        $run = $this->pendingRun($owner, $workflow, $approver);
        AutomationRun::query()->whereKey($run)->update(['created_at' => now()->subDays(8)]);

        $this->getJson("/api/v1/approvals?user_id={$owner->id}&key_id={$approver->id}")->assertOk()->assertJsonCount(0, 'approvals');
        $this->postJson("/api/v1/approvals/{$run}/approve", ['user_id' => $owner->id, 'key_id' => $approver->id, 'idempotency_key' => 'approve-e001'])
            ->assertStatus(409)->assertJsonPath('status', 'expired');
        $this->postJson("/api/v1/approvals/{$run}/approve", ['user_id' => $owner->id, 'key_id' => $approver->id])->assertUnprocessable();
    }
}

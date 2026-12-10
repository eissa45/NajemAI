<?php

namespace Tests\Feature;

use App\Models\AutomationRun;
use App\Models\AutomationWorkflow;
use App\Models\MemoryFile;
use App\Models\NajemPlan;
use App\Models\User;
use App\Services\AgentCatalogService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class WorkflowAutomationTest extends TestCase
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
    }

    private function fakeClaude(string $text = 'الخلاصة: تمت مطابقة الفواتير.'): void
    {
        Http::fake(['api.anthropic.com/*' => Http::response([
            'content' => [['type' => 'text', 'text' => $text]],
            'stop_reason' => 'end_turn',
        ])]);
    }

    private function workflow(User $owner, array $extra = []): int
    {
        return $this->postJson('/api/v1/orchestrator/synthesize', [
            'prompt' => 'تدقيق فواتير الموردين ومطابقة أوامر الشراء',
            'user_id' => $owner->id,
        ] + $extra)->assertCreated()->json('workflow_id');
    }

    public function test_every_agent_has_skills_from_the_library(): void
    {
        $catalog = app(AgentCatalogService::class);
        $ids = array_column($catalog->skills(), 'id');
        $this->assertContains('core-method', $ids);
        foreach ($catalog->agents() as $agent) {
            $this->assertNotEmpty($agent['skills'], $agent['id']);
            $this->assertSame([], array_diff($agent['skills'], $ids), $agent['id']);
        }
        $skills = array_column($catalog->skillsFor([$catalog->find('FIN-030')]), 'id');
        $this->assertSame('core-method', $skills[0]);
        $this->assertContains('uae-einvoicing', $skills);
    }

    public function test_the_skills_audit_gives_every_agent_two_skills_and_uae_specifics(): void
    {
        $catalog = app(AgentCatalogService::class);
        foreach ($catalog->agents() as $agent) {
            $this->assertGreaterThanOrEqual(2, count($agent['skills']), $agent['id']);
        }
        $skills = array_column($catalog->skillsFor([$catalog->find('OPS-019')]), 'id');
        $this->assertSame(['core-method', 'payroll-labour', 'visa-pro-ics'], $skills);
        $lines = implode("\n", $catalog->briefLines([$catalog->find('RE-011')]));
        $this->assertStringContainsString('Trakheesi', $lines);
    }

    public function test_the_library_holds_more_than_189_distinct_skills_each_held_by_an_agent(): void
    {
        $catalog = app(AgentCatalogService::class);
        $skills = $catalog->skills();
        $this->assertGreaterThan(189, count($skills));
        foreach (['id', 'name_ar', 'name_en'] as $key) {
            $values = array_column($skills, $key);
            $this->assertSame(count($values), count(array_unique($values)), $key);
        }
        $held = array_unique(array_merge(...array_map(fn ($a) => $a['skills'], $catalog->agents())));
        $this->assertSame(['core-method'], array_values(array_diff(array_column($skills, 'id'), $held)));
        $this->assertContains('wps-sif-file', array_column($catalog->skillsFor([$catalog->find('FIN-013')]), 'id'));
    }

    public function test_chat_sends_the_agents_skills_to_the_model(): void
    {
        $this->fakeClaude('جواب');
        $this->postJson('/api/v1/chat', [
            'messages' => [['role' => 'user', 'content' => 'كيف أجهز للفوترة الإلكترونية للفواتير؟']],
            'depth' => 'medium', 'mode' => 'chat',
        ])->assertOk();

        Http::assertSent(fn (HttpRequest $r) => str_contains($r['system'], 'المهارات المفعّلة') && str_contains($r['system'], 'Peppol'));
    }

    public function test_marketing_and_real_estate_agents_can_be_pinned(): void
    {
        $owner = User::factory()->create();
        $this->postJson('/api/v1/orchestrator/synthesize', [
            'prompt' => 'حملة رمضان وتجديد عقود الإيجار', 'user_id' => $owner->id, 'agent_ids' => ['MKT-001', 'RE-004'],
            'trigger' => 'weekly', 'notify' => 'email',
        ])->assertCreated()->assertJsonPath('agents.0.id', 'MKT-001')->assertJsonPath('agents.1.id', 'RE-004');

        $saved = AutomationWorkflow::query()->sole();
        $this->assertSame('weekly', $saved->trigger);
        $this->assertSame('email', $saved->notify);
        $this->assertFalse($saved->active);
    }

    public function test_a_manual_run_calls_the_model_with_skills_masks_input_and_emails_the_owner(): void
    {
        $this->fakeClaude();
        $owner = User::factory()->create(['email' => 'owner@example.test']);
        $id = $this->workflow($owner, ['notify' => 'email']);
        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $owner->id, 'notify' => 'email'])->assertOk();

        $run = $this->postJson("/api/v1/workflows/{$id}/run", [
            'user_id' => $owner->id,
            'text' => 'فاتورة المورد، الآيبان AE070331234567890123456',
            'amount_aed' => 12000,
        ])->assertCreated()
            ->assertJsonPath('run.status', AutomationRun::COMPLETED)
            ->assertJsonPath('run.decision', 'AUTO_PASS')
            ->assertJsonPath('run.notified.email', 'not_configured') // MAIL_MAILER=array keeps mail on the server
            ->assertJsonPath('workflow.status', 'live')
            ->json('run');

        $this->assertContains('core-method', $run['skills']);
        $stored = AutomationRun::query()->sole();
        $this->assertStringNotContainsString('AE070331234567890123456', (string) $stored->input_masked);
        Http::assertSent(fn (HttpRequest $r) => str_contains($r['system'], 'المهارات المفعّلة')
            && ! str_contains(json_encode($r->data(), JSON_UNESCAPED_UNICODE), 'AE070331234567890123456'));

        $this->getJson("/api/v1/workflows/{$id}/runs?user_id={$owner->id}")->assertOk()->assertJsonCount(1, 'data');
        $other = User::factory()->create();
        $this->postJson("/api/v1/workflows/{$id}/run", ['user_id' => $other->id])->assertNotFound();
    }

    public function test_an_amount_above_the_limit_waits_for_approval(): void
    {
        $this->fakeClaude();
        $owner = User::factory()->create();
        $id = $this->workflow($owner, ['threshold_aed' => 50000]);

        $this->postJson("/api/v1/workflows/{$id}/run", ['user_id' => $owner->id, 'amount_aed' => 55000])
            ->assertCreated()
            ->assertJsonPath('run.status', AutomationRun::PENDING_APPROVAL)
            ->assertJsonPath('run.decision', 'ESCALATE_WHATSAPP')
            ->assertJsonPath('run.notified.approver', 'not_configured');
    }

    public function test_without_a_model_the_run_is_recorded_as_failed_without_leaking_details(): void
    {
        config(['najem_llm.providers.anthropic.key' => null]);
        Http::fake();
        $owner = User::factory()->create();
        $id = $this->workflow($owner);

        $output = $this->postJson("/api/v1/workflows/{$id}/run", ['user_id' => $owner->id])
            ->assertCreated()->assertJsonPath('run.status', AutomationRun::FAILED)->json('run.output');
        $this->assertStringContainsString('لم يُضبط نموذج', $output);
    }

    public function test_the_webhook_runs_only_a_switched_on_workflow(): void
    {
        $this->fakeClaude();
        $owner = User::factory()->create();
        $id = $this->workflow($owner, ['trigger' => 'message']);
        $this->assertNull($this->getJson("/api/v1/workflows?user_id={$owner->id}")->json('data.0.webhook_token'));

        $token = $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $owner->id, 'active' => true])
            ->assertOk()->assertJsonPath('active', true)->json('webhook_token');
        $this->assertSame(48, strlen($token));

        $this->postJson("/api/v1/hooks/workflows/{$token}", ['text' => 'رسالة جديدة من مورد', 'data' => ['grand_total_aed' => 70000]])
            ->assertStatus(202)->assertJsonPath('status', AutomationRun::PENDING_APPROVAL);
        $this->assertSame('webhook', AutomationRun::query()->sole()->source);

        $this->postJson('/api/v1/hooks/workflows/'.str_repeat('a', 48), ['text' => 'x'])->assertNotFound();
        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $owner->id, 'active' => false])->assertOk();
        $this->postJson("/api/v1/hooks/workflows/{$token}", ['text' => 'x'])->assertNotFound();
    }

    public function test_runs_are_capped_per_day(): void
    {
        $this->fakeClaude();
        config(['najem_orchestrator.max_runs_per_day' => 1]);
        $owner = User::factory()->create();
        $id = $this->workflow($owner);

        $this->postJson("/api/v1/workflows/{$id}/run", ['user_id' => $owner->id])->assertCreated();
        $this->postJson("/api/v1/workflows/{$id}/run", ['user_id' => $owner->id])->assertStatus(429)->assertJsonPath('limit', 'runs');
    }

    public function test_schedule_times_are_8am_uae(): void
    {
        // Tuesday 9 December 2026, 10:00 UAE time.
        $now = CarbonImmutable::parse('2026-12-09 06:00:00', 'UTC');
        $this->assertSame('2026-12-10 04:00', AutomationWorkflow::nextRun('daily', $now)->format('Y-m-d H:i'));
        $this->assertSame('2026-12-13 04:00', AutomationWorkflow::nextRun('weekly', $now)->format('Y-m-d H:i'));
        $this->assertSame('2027-01-01 04:00', AutomationWorkflow::nextRun('monthly', $now)->format('Y-m-d H:i'));
        // 07:00 UAE on a day: today's 08:00 is still ahead.
        $this->assertSame('2026-12-09 04:00', AutomationWorkflow::nextRun('daily', CarbonImmutable::parse('2026-12-09 03:00:00', 'UTC'))->format('Y-m-d H:i'));
    }

    public function test_a_run_reads_the_owners_memory_files_when_the_plan_includes_them(): void
    {
        $this->fakeClaude();
        Storage::fake('local');
        Storage::disk('local')->put('memory/policy.txt', "سياسة الموردين\nتدقيق فواتير الموردين: لا تُعتمد فاتورة بلا أمر شراء، والآيبان AE070331234567890123456 للسداد.");
        $holder = User::factory()->create();
        $holder->forceFill(['najem_plan_id' => NajemPlan::query()->where('slug', 'business')->value('id'), 'najem_plan_until' => now()->addMonth()->toDateString()])->save();
        MemoryFile::create(['user_id' => $holder->id, 'original_name' => 'سياسة الموردين.txt', 'stored_path' => 'memory/policy.txt', 'extension' => 'txt', 'size' => 100, 'sha256' => str_repeat('b', 64)]);

        $id = $this->workflow($holder);
        $run = $this->postJson("/api/v1/workflows/{$id}/run", ['user_id' => $holder->id])->assertCreated()->json('run');

        $this->assertStringContainsString('الملفات التي قُرئت من ذاكرة المنشأة: سياسة الموردين.txt', $run['output']);
        Http::assertSent(fn (HttpRequest $r) => str_contains($r['system'], 'لا تُعتمد فاتورة بلا أمر شراء')
            && str_contains($r['system'], '(سياسة الموردين.txt)')
            && ! str_contains($r['system'], 'AE070331234567890123456'));

        // An account whose plan has no memory files reads none, its own or anyone else's.
        Http::fake(['api.anthropic.com/*' => Http::response(['content' => [['type' => 'text', 'text' => 'تقرير']], 'stop_reason' => 'end_turn'])]);
        $trial = User::factory()->create();
        $other = $this->workflow($trial);
        $plain = $this->postJson("/api/v1/workflows/{$other}/run", ['user_id' => $trial->id])->assertCreated()->json('run');
        $this->assertStringNotContainsString('ذاكرة المنشأة', $plain['output']);
    }

    public function test_the_scheduler_runs_due_workflows_and_moves_them_on(): void
    {
        $this->fakeClaude();
        $owner = User::factory()->create();
        $id = $this->workflow($owner, ['trigger' => 'daily']);
        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $owner->id, 'active' => true])
            ->assertOk()->assertJsonPath('trigger', 'daily');
        $this->assertNotNull(AutomationWorkflow::find($id)->next_run_at);

        $this->artisan('najem:run-workflows')->assertSuccessful();
        $this->assertSame(0, AutomationRun::query()->count(), 'Not due yet.');

        AutomationWorkflow::query()->whereKey($id)->update(['next_run_at' => now()->subMinute()]);
        $this->artisan('najem:run-workflows')->assertSuccessful();

        $run = AutomationRun::query()->sole();
        $this->assertSame('schedule', $run->source);
        $this->assertSame(AutomationRun::COMPLETED, $run->status);
        $this->assertTrue(AutomationWorkflow::find($id)->next_run_at->isFuture());
    }
}

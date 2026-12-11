<?php

namespace Tests\Feature;

use App\Models\NajemPlan;
use App\Models\PurchaseInvoice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PlanLimitsTest extends TestCase
{
    use RefreshDatabase;

    private const LEGAL = 'صياغة صحيفة دعوى للمحكمة التجارية';

    private const PLAIN = 'تدقيق فواتير الموردين ومطابقة أوامر الشراء';

    private function on(string $slug, ?string $until = null): User
    {
        $user = User::factory()->create();
        $user->forceFill([
            'najem_plan_id' => NajemPlan::query()->where('slug', $slug)->value('id'),
            'najem_plan_until' => $until ?? now()->addMonth()->toDateString(),
        ])->save();

        return $user;
    }

    private function invoice(User $user, int $number, float $price = 100): array
    {
        return [
            'user_id' => $user->id,
            'invoice' => ['supplier_name' => 'Gulf Supplies', 'supplier_trn' => '100000000000003', 'invoice_number' => "INV-$number"],
            'lines' => [['description' => 'Paper', 'quantity' => 1, 'unit_price' => $price, 'taxable' => true]],
        ];
    }

    public function test_a_trial_account_saves_three_workflows_and_a_plan_raises_the_limit(): void
    {
        $user = User::factory()->create();
        foreach (range(1, 3) as $n) {
            $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN." $n", 'user_id' => $user->id])->assertCreated();
        }
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $user->id])
            ->assertStatus(403)->assertJsonPath('limit', 'workflows');

        $this->getJson("/api/v1/account?user_id={$user->id}")->assertOk()
            ->assertJsonPath('usage.tier', 'trial')
            ->assertJsonPath('usage.workflows', ['used' => 3, 'limit' => 3])
            ->assertJsonPath('usage.invoices', ['used' => 0, 'limit' => 5])
            ->assertJsonPath('usage.legal', false);

        $user->forceFill(['najem_plan_id' => NajemPlan::query()->where('slug', 'starter')->value('id'), 'najem_plan_until' => now()->toDateString()])->save();
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $user->id])->assertCreated();
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('usage.workflows', ['used' => 4, 'limit' => 10]);

        // A plan that ran out yesterday is the trial again.
        $user->forceFill(['najem_plan_until' => now()->subDay()->toDateString()])->save();
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $user->id])->assertStatus(403);
    }

    public function test_an_administrator_can_lift_a_plans_limits_for_one_account(): void
    {
        $user = $this->on('starter');
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertOk()
            ->assertJsonPath('usage.workflows.limit', 10)
            ->assertJsonPath('usage.invoices.limit', 50);

        $user->forceFill(['najem_limits_lifted' => true])->save();
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertOk()
            ->assertJsonPath('usage.tier', 'starter')
            ->assertJsonPath('usage.workflows.limit', null)
            ->assertJsonPath('usage.invoices.limit', null)
            ->assertJsonPath('usage.seats.limit', null)
            ->assertJsonPath('usage.files.limit', null)
            ->assertJsonPath('usage.legal', false);
        foreach (range(1, 11) as $n) {
            $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN." $n", 'user_id' => $user->id])->assertCreated();
        }

        // The flag does nothing once the plan has run out: the account is on the trial again.
        $user->forceFill(['najem_plan_until' => now()->subDay()->toDateString()])->save();
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('usage.tier', 'trial')->assertJsonPath('usage.invoices.limit', 5);
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $user->id])->assertStatus(403);
    }

    public function test_invoices_are_counted_per_account_per_month(): void
    {
        Http::fake();
        $user = User::factory()->create();
        foreach (range(1, 5) as $n) {
            $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, $n))->assertCreated();
        }
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 6))->assertStatus(403)->assertJsonPath('limit', 'invoices');
        $this->assertSame(5, PurchaseInvoice::query()->where('user_id', $user->id)->count());

        // Another account has its own count, and last month's invoices do not count.
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice(User::factory()->create(), 7))->assertCreated();
        PurchaseInvoice::query()->where('user_id', $user->id)->update(['created_at' => now()->subMonth()]);
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 8))->assertCreated();
    }

    public function test_a_duplicate_invoice_is_looked_for_only_within_the_account(): void
    {
        Http::fake();
        $first = User::factory()->create();
        $second = User::factory()->create();

        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($first, 1))->assertCreated()->json('reference');

        // Another organisation may post the same supplier invoice, and learns nothing about the first.
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($second, 1))->assertCreated();

        // The same account posting it again is stopped, with its own reference.
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($first, 1))
            ->assertStatus(409)->assertJsonPath('reference', $reference);
        $this->assertSame(2, PurchaseInvoice::count());
    }

    public function test_legal_questions_need_the_business_plan(): void
    {
        Http::fake();
        $starter = $this->on('starter');
        $business = $this->on('business');

        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL, 'user_id' => $starter->id])
            ->assertStatus(403)->assertJsonPath('limit', 'legal');
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'force_local_ollama' => true, 'user_id' => $starter->id])->assertStatus(403);
        $chat = ['messages' => [['role' => 'user', 'content' => self::LEGAL]], 'depth' => 'medium', 'mode' => 'chat'];
        $this->postJson('/api/v1/chat', $chat + ['user_id' => $starter->id])->assertStatus(403)->assertJsonPath('limit', 'legal');

        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL, 'user_id' => $business->id])->assertCreated();
        $this->postJson('/api/v1/chat', $chat + ['user_id' => $business->id])->assertOk()->assertJsonPath('legal_context', true);

        // A saved workflow cannot be turned into a legal one on a plan without the model.
        $id = $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $starter->id])->json('workflow_id');
        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $starter->id, 'prompt' => self::LEGAL])->assertStatus(403);
        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $starter->id, 'name' => 'الموردون'])->assertOk();
    }

    public function test_whatsapp_escalation_is_for_the_enterprise_plan_and_administrators_are_not_limited(): void
    {
        config()->set('najem_orchestrator.whatsapp', ['token' => 't', 'phone_number_id' => '1', 'approver' => '+971500000000', 'graph_version' => 'v21.0']);
        Http::fake(['graph.facebook.com/*' => Http::response(['messages' => [['id' => 'wamid.1']]])]);

        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($this->on('business'), 1, 60000))
            ->assertCreated()->assertJsonPath('status', 'pending_approval')->assertJsonPath('escalation_status', 'not_configured');
        Http::assertNothingSent();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($this->on('enterprise'), 2, 60000))
            ->assertCreated()->assertJsonPath('escalation_status', 'sent');

        $admin = User::factory()->create();
        $admin->forceFill(['role' => 'admin'])->save();
        foreach (range(1, 4) as $n) {
            $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN." $n", 'user_id' => $admin->id])->assertCreated();
        }
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL, 'user_id' => $admin->id])->assertCreated();
        $this->getJson("/api/v1/account?user_id={$admin->id}")->assertJsonPath('usage.unlimited', true)->assertJsonPath('usage.workflows.limit', null);
    }

    public function test_an_approval_limit_of_zero_means_no_ceiling(): void
    {
        $lines = ['lines' => [['description' => 'Machine', 'quantity' => 1, 'unit_price' => 900000, 'taxable' => true]]];
        $this->postJson('/api/v1/invoices/audit-recalculate', $lines + ['threshold_aed' => 0])->assertOk()->assertJsonPath('decision', 'AUTO_PASS');
        $this->postJson('/api/v1/invoices/audit-recalculate', $lines + ['threshold_aed' => 1000])->assertOk()->assertJsonPath('decision', 'ESCALATE_WHATSAPP');

        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'threshold_aed' => 0])
            ->assertCreated()->assertJsonPath('threshold_aed', 0)->assertJsonPath('stages.3.detail_ar', 'بدون سقف: اعتماد تلقائي لكل المبالغ');
    }

    public function test_a_plan_covers_a_number_of_users_who_share_its_limits(): void
    {
        $starter = $this->on('starter');
        $this->postJson('/api/v1/account/team', ['user_id' => $starter->id, 'email' => 'a@example.test'])
            ->assertStatus(403)->assertJsonPath('limit', 'seats');

        $holder = $this->on('business');
        $this->postJson('/api/v1/account/team', ['user_id' => $holder->id, 'email' => $holder->email])->assertStatus(422);
        $member = User::factory()->create(['email' => 'Member@Example.test']);
        $this->postJson('/api/v1/account/team', ['user_id' => $holder->id, 'email' => ' member@example.test'])
            ->assertCreated()->assertJsonPath('seats', ['used' => 2, 'limit' => 5])
            ->assertJsonPath('members.0.joined', true)->assertJsonPath('members.0.covered', true)->assertJsonPath('members.0.accepted', false);
        // Being added is an invitation: until the member accepts, nothing is shared.
        $this->getJson("/api/v1/account?user_id={$member->id}")->assertJsonPath('usage.tier', 'trial')->assertJsonPath('usage.team_owner', null);
        $this->getJson("/api/v1/account/team?user_id={$member->id}")
            ->assertJsonPath('member_of.name', $holder->name)->assertJsonPath('member_of.accepted', false)->assertJsonPath('member_of.covered', false);
        $this->postJson('/api/v1/account/team/membership', ['user_id' => $holder->id])->assertNotFound();
        $this->postJson('/api/v1/account/team/membership', ['user_id' => $member->id])
            ->assertOk()->assertJsonPath('member_of.accepted', true)->assertJsonPath('member_of.covered', true);
        // An email belongs to one team, and a member cannot build a team of their own plan-less account.
        $this->postJson('/api/v1/account/team', ['user_id' => $this->on('business')->id, 'email' => 'member@example.test'])->assertStatus(422);
        $this->postJson('/api/v1/account/team', ['user_id' => $member->id, 'email' => 'x@example.test'])->assertStatus(403);

        foreach (range(1, 3) as $n) {
            $this->postJson('/api/v1/account/team', ['user_id' => $holder->id, 'email' => "m$n@example.test"])->assertCreated();
        }
        $this->postJson('/api/v1/account/team', ['user_id' => $holder->id, 'email' => 'm4@example.test'])
            ->assertStatus(403)->assertJsonPath('limit', 'seats');

        // The member works under the holder's plan, and usage is counted across the team.
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL, 'user_id' => $member->id])->assertCreated();
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $holder->id])->assertCreated();
        $this->getJson("/api/v1/account?user_id={$member->id}")->assertOk()
            ->assertJsonPath('usage.tier', 'business')->assertJsonPath('usage.team_owner', $holder->name)
            ->assertJsonPath('usage.workflows', ['used' => 2, 'limit' => 50])->assertJsonPath('usage.seats', ['used' => 5, 'limit' => 5]);
        $this->getJson("/api/v1/account/team?user_id={$member->id}")->assertJsonPath('member_of.name', $holder->name)->assertJsonPath('member_of.covered', true);

        // When the holder's plan ends, the member is on the trial again.
        $holder->forceFill(['najem_plan_until' => now()->subDay()->toDateString()])->save();
        $this->getJson("/api/v1/account?user_id={$member->id}")->assertJsonPath('usage.tier', 'trial')->assertJsonPath('usage.team_owner', null);
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL, 'user_id' => $member->id])->assertStatus(403);
        $holder->forceFill(['najem_plan_until' => now()->addMonth()->toDateString()])->save();

        // The holder removes a member; a member can leave.
        $first = $this->getJson("/api/v1/account/team?user_id={$holder->id}")->json('members.1.id');
        $this->deleteJson("/api/v1/account/team/{$first}?user_id={$member->id}")->assertNotFound();
        $this->deleteJson("/api/v1/account/team/{$first}?user_id={$holder->id}")->assertOk()->assertJsonPath('seats.used', 4);
        $this->deleteJson("/api/v1/account/team/membership?user_id={$member->id}")->assertOk()->assertJsonPath('member_of', null);
        $this->getJson("/api/v1/account?user_id={$member->id}")->assertJsonPath('usage.tier', 'trial');

        // Deleting the holder's account removes its team.
        $this->deleteJson('/api/v1/account', ['user_id' => $holder->id, 'confirm_email' => $holder->email])->assertOk();
        $this->assertSame(0, \Illuminate\Support\Facades\DB::table('najem_team_members')->count());
    }

    public function test_memory_files_belong_to_the_team_and_need_a_plan_that_includes_them(): void
    {
        \Illuminate\Support\Facades\Storage::fake('local');
        config(['najem_orchestrator.plan_limits.business.files' => 2]);
        $upload = fn (User $user, string $name, string $text) => $this->post('/api/v1/account/files', [
            'user_id' => $user->id,
            'file' => \Illuminate\Http\UploadedFile::fake()->createWithContent($name, $text),
        ], ['Accept' => 'application/json']);
        $ask = fn (?User $user) => $this->postJson('/api/v1/chat', [
            'messages' => [['role' => 'user', 'content' => 'ما سعر خدمة الزعفران الفاخر؟']],
            'depth' => 'medium', 'mode' => 'chat', 'user_id' => $user?->id,
        ])->assertOk()->json('sources');
        config(['najem_llm.providers.openai.key' => null, 'najem_llm.providers.anthropic.key' => null, 'najem_llm.providers.gemini.key' => null]);

        // Trial and starter plans do not include memory files.
        $starter = $this->on('starter');
        $upload($starter, 'a.txt', 'x')->assertStatus(403)->assertJsonPath('limit', 'files');

        $holder = $this->on('business');
        $member = User::factory()->create(['email' => 'member@example.test']);
        $this->postJson('/api/v1/account/team', ['user_id' => $holder->id, 'email' => 'member@example.test'])->assertCreated();
        // An invited member's uploads do not go to the holder before they accept.
        $upload($member, 'early.txt', 'x')->assertStatus(403)->assertJsonPath('limit', 'files');
        $this->postJson('/api/v1/account/team/membership', ['user_id' => $member->id])->assertOk();
        $id = $upload($member, 'prices.txt', 'سعر خدمة الزعفران الفاخر 450 درهماً للكيلو')->assertCreated()->json('id');
        $upload($holder, 'again.txt', 'سعر خدمة الزعفران الفاخر 450 درهماً للكيلو')->assertStatus(409);
        $upload($holder, 'b.txt', 'second file')->assertCreated();
        $upload($holder, 'c.txt', 'third file')->assertStatus(403)->assertJsonPath('limit', 'files');
        $this->getJson("/api/v1/account/files?user_id={$holder->id}")->assertOk()
            ->assertJsonPath('used', 2)->assertJsonPath('limit', 2)->assertJsonCount(2, 'files');
        $this->getJson("/api/v1/account?user_id={$member->id}")->assertJsonPath('usage.files', ['used' => 2, 'limit' => 2]);

        // The team reads its files; another account, and the administrators, do not.
        $this->assertSame('prices.txt', $ask($member)[0]['name']);
        $other = $this->on('business');
        $this->assertSame([], $ask($other));
        $this->assertSame([], $ask(null));
        $this->get("/api/v1/account/files/$id?user_id={$other->id}")->assertNotFound();
        $this->deleteJson("/api/v1/account/files/$id", ['user_id' => $other->id])->assertNotFound();
        $this->get("/api/v1/settings/files/$id")->assertNotFound();
        $this->getJson('/api/v1/settings')->assertJsonCount(0, 'files');
        // The same document may be kept by another account.
        $upload($other, 'prices.txt', 'سعر خدمة الزعفران الفاخر 450 درهماً للكيلو')->assertCreated();

        // When the plan runs out the files stay, but Najem no longer reads them.
        $holder->forceFill(['najem_plan_until' => now()->subDay()->toDateString()])->save();
        $this->assertSame([], $ask($holder));
        $this->getJson("/api/v1/account/files?user_id={$holder->id}")->assertJsonPath('used', 2)->assertJsonPath('limit', 0);
        $this->deleteJson("/api/v1/account/files/$id", ['user_id' => $holder->id])->assertOk();

        // Deleting the account removes its files.
        $this->deleteJson('/api/v1/account', ['user_id' => $holder->id, 'confirm_email' => $holder->email])->assertOk();
        $this->assertSame(1, \App\Models\MemoryFile::query()->count());
    }

    public function test_a_pdf_memory_file_is_read_from_the_text_sent_with_it(): void
    {
        \Illuminate\Support\Facades\Storage::fake('local');
        config(['najem_llm.providers.openai.key' => null, 'najem_llm.providers.anthropic.key' => null, 'najem_llm.providers.gemini.key' => null]);
        $holder = $this->on('business');
        $upload = fn (string $name, ?string $text) => $this->post('/api/v1/account/files', array_filter([
            'user_id' => $holder->id,
            'file' => \Illuminate\Http\UploadedFile::fake()->createWithContent($name, '%PDF-1.4 '.$name),
            'text' => $text,
        ]), ['Accept' => 'application/json']);
        $ask = fn () => $this->postJson('/api/v1/chat', [
            'messages' => [['role' => 'user', 'content' => 'ما سعر خدمة الزعفران الفاخر؟']],
            'depth' => 'medium', 'mode' => 'chat', 'user_id' => $holder->id,
        ])->assertOk()->json('sources');

        // A scanned PDF arrives without text: it is kept, flagged, and not read.
        $upload('scan.pdf', null)->assertCreated()->assertJsonPath('searchable', false);
        $this->assertSame([], $ask());

        $id = $upload('prices.pdf', 'سعر خدمة الزعفران الفاخر 450 درهماً للكيلو')->assertCreated()->assertJsonPath('searchable', true)->json('id');
        $this->assertSame('prices.pdf', $ask()[0]['name']);

        // Deleting the file removes the text kept beside it.
        $memory = \App\Models\MemoryFile::query()->findOrFail($id);
        \Illuminate\Support\Facades\Storage::disk('local')->assertExists($memory->textPath());
        $this->deleteJson("/api/v1/account/files/$id", ['user_id' => $holder->id])->assertOk();
        \Illuminate\Support\Facades\Storage::disk('local')->assertMissing([$memory->stored_path, $memory->textPath()]);
    }
}

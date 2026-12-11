<?php

namespace Tests\Feature;

use App\Models\ToolCall;
use App\Models\User;
use App\Services\Cost\CostScope;
use App\Services\Docs\ArabicText;
use App\Services\Docs\RichText;
use App\Services\Llm\LlmGateway;
use App\Services\Cost\PaidCallBlocked;
use App\Services\Tools\NajemTools;
use App\Services\Tools\Registry\RoleRouter;
use App\Services\Workspace\Workspace;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\Feature\Concerns\WorkspaceFixtures;
use Tests\TestCase;

class WorkspaceDocsTest extends TestCase
{
    use RefreshDatabase;
    use WorkspaceFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        config(['najem_orchestrator.token' => 'test-token']);
    }

    public function test_a_team_shares_one_workspace_and_strangers_see_nothing(): void
    {
        [$holder, $member] = $this->team();
        $stranger = $this->holder();
        $this->assertSame($holder->id, Workspace::of($member)->id);
        $this->assertSame('member', Workspace::of($member)->role);
        $this->assertFalse(Workspace::of($member)->can('automations.manage'));

        $doc = $this->postJson('/api/v1/docs', ['user_id' => $member->id, 'title' => 'محضر الاجتماع', 'markdown' => "# المحضر\n- [ ] إرسال العرض\n| البند | المبلغ |\n|---|---|\n| تصميم | 500 |"], $this->headers())
            ->assertCreated()->json();
        $this->assertSame("المحضر\n[ ] إرسال العرض\n| البند | المبلغ |\n| تصميم | 500 |", RichText::toText($doc['content']));

        $this->getJson("/api/v1/docs/{$doc['uuid']}?user_id={$holder->id}", $this->headers())->assertOk()->assertJsonPath('title', 'محضر الاجتماع');
        $this->getJson("/api/v1/docs/{$doc['uuid']}?user_id={$stranger->id}", $this->headers())->assertNotFound();
        $this->getJson("/api/v1/docs?user_id={$stranger->id}", $this->headers())->assertJsonCount(0, 'docs');
    }

    public function test_private_pages_saving_conflicts_versions_and_restore(): void
    {
        [$holder, $member] = $this->team();
        $uuid = $this->postJson('/api/v1/docs', ['user_id' => $holder->id, 'title' => 'خطة', 'markdown' => 'الأولى', 'visibility' => 'private'], $this->headers())->json('uuid');
        $this->getJson("/api/v1/docs/$uuid?user_id={$member->id}", $this->headers())->assertNotFound();
        $this->postJson("/api/v1/docs/$uuid/share", ['user_id' => $holder->id, 'member_id' => $member->id, 'permission' => 'view'], $this->headers())->assertOk();
        $this->getJson("/api/v1/docs/$uuid?user_id={$member->id}", $this->headers())->assertOk()->assertJsonPath('can_edit', false);
        $this->putJson("/api/v1/docs/$uuid", ['user_id' => $member->id, 'base_version' => 1, 'title' => 'x'], $this->headers())->assertForbidden();

        $content = RichText::fromMarkdown('الثانية');
        $this->putJson("/api/v1/docs/$uuid", ['user_id' => $holder->id, 'base_version' => 1, 'content' => $content, 'mark_version' => true], $this->headers())->assertOk()->assertJsonPath('version', 2);
        // A save from an editor that opened version 1 is refused instead of overwriting version 2.
        $this->putJson("/api/v1/docs/$uuid", ['user_id' => $holder->id, 'base_version' => 1, 'content' => RichText::fromMarkdown('قديمة')], $this->headers())
            ->assertStatus(409)->assertJsonPath('code', 'version_conflict');

        $versions = $this->getJson("/api/v1/docs/$uuid/versions?user_id={$holder->id}", $this->headers())->json('versions');
        $first = collect($versions)->firstWhere('version', 1)['id'];
        $this->postJson("/api/v1/docs/$uuid/versions/$first/restore", ['user_id' => $holder->id], $this->headers())->assertOk();
        $this->assertSame('الأولى', RichText::toText($this->getJson("/api/v1/docs/$uuid?user_id={$holder->id}", $this->headers())->json('content')));
    }

    public function test_content_is_checked_and_script_links_are_refused(): void
    {
        $holder = $this->holder();
        $bad = ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'x', 'marks' => [['type' => 'link', 'attrs' => ['href' => 'javascript:alert(1)']]]]]]]];
        $this->postJson('/api/v1/docs', ['user_id' => $holder->id, 'content' => $bad], $this->headers())->assertStatus(422);
        $this->postJson('/api/v1/docs', ['user_id' => $holder->id, 'content' => ['type' => 'doc', 'content' => [['type' => 'iframe']]]], $this->headers())->assertStatus(422);
    }

    public function test_arabic_search_matches_spelling_variants(): void
    {
        $holder = $this->holder();
        $this->postJson('/api/v1/docs', ['user_id' => $holder->id, 'title' => 'سياسة الإجازات', 'markdown' => 'تُمنح الإجازة السنويّة بعد سنة'], $this->headers())->assertCreated();
        $this->postJson('/api/v1/docs', ['user_id' => $holder->id, 'title' => 'قائمة الموردين', 'markdown' => 'مكتبة الخليج'], $this->headers())->assertCreated();
        $this->assertSame('الاجازه', ArabicText::fold('الإجازة'));

        $this->getJson("/api/v1/docs?user_id={$holder->id}&q=".urlencode('الاجازة السنوية'), $this->headers())
            ->assertJsonCount(1, 'docs')->assertJsonPath('docs.0.title', 'سياسة الإجازات');
        $this->getJson("/api/v1/docs?user_id={$holder->id}&q=".urlencode('مكتبه'), $this->headers())->assertJsonPath('docs.0.title', 'قائمة الموردين');
    }

    public function test_read_only_links_expire_and_can_be_revoked(): void
    {
        $holder = $this->holder();
        $uuid = $this->postJson('/api/v1/docs', ['user_id' => $holder->id, 'title' => 'عرض سعر', 'markdown' => 'المبلغ 900'], $this->headers())->json('uuid');
        $made = $this->postJson("/api/v1/docs/$uuid/links", ['user_id' => $holder->id, 'days' => 7], $this->headers())->assertCreated()->json();
        $this->getJson("/api/v1/docs/shared/{$made['token']}", $this->headers())->assertOk()->assertJsonPath('title', 'عرض سعر');
        $this->assertDatabaseMissing('share_links', ['token_hash' => $made['token']]);

        $this->travel(8)->days();
        $this->getJson("/api/v1/docs/shared/{$made['token']}", $this->headers())->assertNotFound();
        $this->travelBack();
        $this->deleteJson("/api/v1/docs/$uuid/links/{$made['id']}", ['user_id' => $holder->id], $this->headers())->assertOk();
        $this->getJson("/api/v1/docs/shared/{$made['token']}", $this->headers())->assertNotFound();
    }

    public function test_agents_use_document_tools_through_the_registry_with_an_audit_row(): void
    {
        [$holder, $member] = $this->team();
        $this->assertSame(['knowledge'], RoleRouter::rolesFor('لخص لي مستند سياسة الإجازات'));

        $tools = NajemTools::for($member->id, 'أنشئ مستند ملاحظات');
        $this->assertContains('docs_create', array_column($tools->definitions(), 'name'));
        $made = $tools->call('docs_create', ['title' => 'ملاحظات العميل', 'markdown' => '- يريد عرضاً قبل الخميس']);
        $this->assertArrayHasKey('doc_id', $made);

        $found = NajemTools::for($holder->id, 'ابحث في المستندات')->call('docs_search', ['query' => 'العميل']);
        $this->assertSame('ملاحظات العميل', $found['results'][0]['title']);

        // A stranger's agent cannot read the team's document even with its id.
        $stranger = $this->holder();
        $this->assertSame('not_found', NajemTools::for($stranger->id, 'اقرأ المستند')->call('docs_read', ['doc_id' => $made['doc_id']])['error']);
        $this->assertSame(3, ToolCall::query()->count());
        $this->assertSame('chat', ToolCall::query()->first()->source);

        // Without a matching role, chat offers no workspace tools.
        $this->assertNotContains('docs_create', array_column(NajemTools::for($member->id, 'كم سعر الدرهم')->definitions(), 'name'));
    }

    public function test_the_tool_catalogue_and_call_endpoint(): void
    {
        [$holder] = $this->team();
        $this->getJson("/api/v1/tools/catalog?user_id={$holder->id}", $this->headers())->assertOk()
            ->assertJsonPath('roles.knowledge.ar', 'وكيل المعرفة')
            ->assertJsonFragment(['name' => 'docs_create', 'cost' => 'hosting', 'permission' => 'docs.write', 'allowed' => true]);
        $this->postJson('/api/v1/tools/docs_create/call', ['user_id' => $holder->id, 'input' => ['title' => 'من الشاشة', 'markdown' => 'نص']], $this->headers())
            ->assertOk()->assertJsonStructure(['doc_id']);
        $this->postJson('/api/v1/tools/nothing_here/call', ['user_id' => $holder->id], $this->headers())->assertNotFound();
    }

    public function test_a_zero_budget_run_refuses_every_paid_model_call_before_it_is_made(): void
    {
        Http::fake();
        $this->expectException(PaidCallBlocked::class);
        try {
            app(CostScope::class)->zeroApi(fn () => app(LlmGateway::class)->complete('anthropic', 'medium', 's', [['role' => 'user', 'content' => 'x']]), 'test');
        } finally {
            Http::assertNothingSent();
        }
    }

    public function test_notifications_are_per_person_and_deduplicated(): void
    {
        [$holder, $member] = $this->team();
        $notifier = app(\App\Services\Notifications\Notifier::class);
        $notifier->notify($holder->id, $member->id, 'task.due', 'مهمة مستحقة', dedupe: 'task:1:due');
        $this->assertNull($notifier->notify($holder->id, $member->id, 'task.due', 'مهمة مستحقة', dedupe: 'task:1:due'));

        $this->getJson("/api/v1/notifications?user_id={$member->id}", $this->headers())->assertJsonPath('unread', 1);
        $this->getJson("/api/v1/notifications?user_id={$holder->id}", $this->headers())->assertJsonPath('unread', 0);
        $this->postJson('/api/v1/notifications/read', ['user_id' => $member->id], $this->headers())->assertOk();
        $this->getJson("/api/v1/notifications?user_id={$member->id}", $this->headers())->assertJsonPath('unread', 0);
    }
}

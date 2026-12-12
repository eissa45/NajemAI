<?php

namespace Tests\Feature;

use App\Models\AutomationRun;
use App\Models\AutomationWorkflow;
use App\Models\Doc;
use App\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use App\Mail\NajemMail;
use App\Services\WorkflowRunner;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Tests\Feature\Concerns\WorkspaceFixtures;
use Tests\TestCase;

class OutputsBoxTest extends TestCase
{
    use RefreshDatabase;
    use WorkspaceFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        config(['najem_orchestrator.token' => 'test-token']);
        Cache::flush();
    }

    private function workflowRun(User $user, string $name, string $prompt, string $output, string $status = AutomationRun::COMPLETED): AutomationRun
    {
        $workflow = AutomationWorkflow::query()->create([
            'user_id' => $user->id, 'name' => $name, 'prompt_masked' => $prompt, 'engine' => 'cloud',
            'threshold_aed' => 0, 'agents' => [], 'dag' => [], 'status' => 'active', 'trigger' => 'upload', 'notify' => 'email', 'active' => true,
        ]);

        return AutomationRun::query()->create([
            'workflow_id' => $workflow->id, 'user_id' => $user->id, 'source' => 'manual', 'status' => $status,
            'output_masked' => $output, 'agents' => [], 'skills' => [], 'notified' => [],
        ]);
    }

    /** The file engine in place and verified; the process is a stand-in that writes a real-looking file. */
    private function filesReady(): void
    {
        $dir = sys_get_temp_dir().'/najem-export-'.uniqid();
        mkdir($dir.'/assets', 0777, true);
        touch("$dir/export.py");
        file_put_contents("$dir/verified.json", json_encode(['export' => true]));
        config(['najem_engines.dir' => $dir, 'najem_engines.export.python' => PHP_BINARY]);
        Storage::fake('local');
        Cache::flush();
        Process::fake(function (PendingProcess $process) {
            $args = $process->command;
            $format = $args[array_search('--format', $args, true) + 1];
            $out = $args[array_search('--output', $args, true) + 1];
            file_put_contents($out, $format === 'pdf' ? "%PDF-1.7\n" : "PK\x03\x04 $format");

            return Process::result('{"done": true}');
        });
    }

    private function box(User $user, string $query = ''): \Illuminate\Testing\TestResponse
    {
        return $this->getJson('/api/v1/outputs?user_id='.$user->id.$query, $this->headers());
    }

    public function test_workflow_results_and_workspace_automations_share_one_box_sorted_onto_shelves(): void
    {
        [$holder, $member] = $this->team();
        $contract = $this->workflowRun($holder, 'مراجعة عقود الموردين', 'راجع العقد وبنوده', "# مراجعة عقد التوريد\n\nالبند الخامس يحتاج تعديلاً.");
        $this->travel(1)->minutes();
        $this->workflowRun($holder, 'تدقيق الفواتير', 'دقق الفاتورة وضريبتها', 'الفاتورة سليمة.');
        $this->travel(1)->minutes();

        // A workspace automation (voice command) creating a task lands in the same box.
        $this->putJson('/api/v1/automations/voice_command', ['user_id' => $holder->id, 'enabled' => true], $this->headers())->assertOk();
        $this->postJson('/api/v1/voice-command', ['user_id' => $member->id, 'text' => 'أنشئ مهمة مراجعة عقد المورد غداً'], $this->headers())->assertStatus(202);
        $this->assertSame(1, Task::query()->count());

        $box = $this->box($holder)->assertOk();
        $box->assertJsonPath('total', 3)
            ->assertJsonPath('data.0.origin', 'workspace')
            ->assertJsonPath('data.0.kind', 'tasks')
            ->assertJsonPath('data.0.items.0.type', 'task')
            ->assertJsonPath('data.0.items.0.title', 'مراجعة عقد المورد')
            ->assertJsonPath('data.1.kind', 'invoices')
            ->assertJsonPath('data.2.kind', 'contracts')
            ->assertJsonPath('data.2.title', 'مراجعة عقد التوريد');
        $kinds = collect($box->json('kinds'))->keyBy('key');
        $this->assertSame(1, $kinds['contracts']['count']);
        $this->assertSame(1, $kinds['invoices']['count']);

        // Shelf filter and search.
        $this->box($holder, '&kind=contracts')->assertJsonPath('total', 1)->assertJsonPath('data.0.key', 'wf-'.$contract->id);
        $this->box($holder, '&q='.urlencode('البند الخامس'))->assertJsonPath('total', 1);

        // Reading one result in full.
        $this->getJson('/api/v1/outputs/wf-'.$contract->id.'?user_id='.$holder->id, $this->headers())
            ->assertOk()->assertJsonPath('body', "# مراجعة عقد التوريد\n\nالبند الخامس يحتاج تعديلاً.");

        // Another person's workflow results are not theirs to see; the workspace results are shared.
        $this->box($member)->assertJsonPath('total', 1)->assertJsonPath('data.0.origin', 'workspace');
        $this->getJson('/api/v1/outputs/wf-'.$contract->id.'?user_id='.$member->id, $this->headers())->assertNotFound();
    }

    public function test_a_result_is_kept_as_a_document_once_in_the_outputs_folder(): void
    {
        [$holder] = $this->team();
        $run = $this->workflowRun($holder, 'صياغة العقود', 'اكتب عقد إيجار', "# عقد إيجار مكتب\n\nالطرف الأول: المؤجر.");

        $first = $this->postJson('/api/v1/outputs/wf-'.$run->id.'/save', ['user_id' => $holder->id], $this->headers())->assertCreated();
        $doc = Doc::query()->where('uuid', $first->json('doc'))->firstOrFail();
        $this->assertSame('عقد إيجار مكتب', $doc->title);
        $this->assertSame('automation', $doc->source);
        $this->assertContains('العقود والاتفاقيات', $doc->tags);
        $this->assertSame('صندوق المخرجات', \App\Models\DocFolder::query()->whereKey($doc->folder_id)->value('name'));
        $this->assertStringContainsString('الطرف الأول', $doc->text);

        $this->postJson('/api/v1/outputs/wf-'.$run->id.'/save', ['user_id' => $holder->id], $this->headers())
            ->assertOk()->assertJsonPath('doc', $doc->uuid)->assertJsonPath('existing', true);
        $this->assertSame(1, Doc::query()->count());
        $this->box($holder)->assertJsonPath('data.0.saved_doc', $doc->uuid);
    }

    public function test_failed_runs_say_so_without_their_internal_error(): void
    {
        [$holder] = $this->team();
        $this->workflowRun($holder, 'تقرير المبيعات', 'لخص المبيعات', '', AutomationRun::FAILED);

        $box = $this->box($holder)->assertOk()->assertJsonPath('data.0.state', 'failed')->assertJsonPath('data.0.kind', 'reports');
        $this->assertArrayNotHasKey('error', $box->json('data.0'));
        $this->getJson('/api/v1/outputs/ws-999?user_id='.$holder->id, $this->headers())->assertNotFound();
        $this->getJson('/api/v1/outputs/zz-1?user_id='.$holder->id, $this->headers())->assertNotFound();
    }

    public function test_each_result_downloads_as_the_file_of_its_kind(): void
    {
        [$holder] = $this->team();
        $this->filesReady();
        $contract = $this->workflowRun($holder, 'مراجعة عقود الموردين', 'راجع العقد', "# عقد التوريد\n\nبند.");
        $invoice = $this->workflowRun($holder, 'تدقيق الفواتير', 'دقق الفاتورة', "| البند | المبلغ |\n|---|---|\n| أ | 10 |");

        $this->box($holder)->assertJsonPath('files.available', true)
            ->assertJsonPath('data.0.format', 'xlsx')->assertJsonPath('data.1.format', 'docx');

        $word = $this->get('/api/v1/outputs/wf-'.$contract->id.'/file?user_id='.$holder->id, $this->headers())->assertOk();
        $this->assertStringStartsWith('application/vnd.openxmlformats-officedocument.wordprocessingml', $word->headers->get('content-type'));
        $this->assertStringContainsString('.docx', $word->headers->get('content-disposition'));
        $this->get('/api/v1/outputs/wf-'.$invoice->id.'/file?user_id='.$holder->id, $this->headers())
            ->assertOk()->assertHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        $pdf = $this->get('/api/v1/outputs/wf-'.$contract->id.'/file?format=pdf&user_id='.$holder->id, $this->headers())->assertOk();
        $this->assertSame('application/pdf', $pdf->headers->get('content-type'));
        // Built once per result and format, then kept.
        $this->get('/api/v1/outputs/wf-'.$contract->id.'/file?format=pdf&user_id='.$holder->id, $this->headers())->assertOk();
        Process::assertRanTimes(fn (PendingProcess $p) => in_array('pdf', $p->command, true), 1);

        $this->getJson('/api/v1/outputs/wf-'.$contract->id.'/file?format=exe&user_id='.$holder->id, $this->headers())->assertStatus(422);
    }

    public function test_without_the_file_engine_the_download_says_so(): void
    {
        [$holder] = $this->team();
        $run = $this->workflowRun($holder, 'تقرير', 'لخص', 'نص.');
        $this->box($holder)->assertJsonPath('files.available', false);
        $this->getJson('/api/v1/outputs/wf-'.$run->id.'/file?user_id='.$holder->id, $this->headers())
            ->assertStatus(503)->assertJsonPath('code', 'engine_not_ready');
    }

    public function test_the_result_email_comes_from_najem_with_the_file_attached(): void
    {
        [$holder] = $this->team();
        $this->filesReady();
        $run = $this->workflowRun($holder, 'مراجعة عقود الموردين', 'راجع العقد', "# مراجعة عقد التوريد\n\n- **البند 7** يحتاج تعديلاً.\n\n<script>alert(1)</script>");
        $mail = app(WorkflowRunner::class)->resultMail($holder, $run->workflow, $run);

        $this->assertInstanceOf(NajemMail::class, $mail);
        $this->assertSame('noreply@najemai.ae', $mail->envelope()->from->address);
        $this->assertSame('نجم Najem AI', $mail->envelope()->from->name);
        $this->assertSame('نجم — مراجعة عقد التوريد', $mail->envelope()->subject);
        $this->assertStringEndsWith('.docx', $mail->file['name']);
        $this->assertCount(1, $mail->attachments());

        $html = $mail->render();
        $this->assertStringContainsString('dir="rtl"', $html);
        $this->assertStringContainsString('<strong>البند 7</strong>', $html);
        $this->assertStringContainsString('افتح صندوق المخرجات', $html);
        $this->assertStringContainsString('الملف المرفق', $html);
        $this->assertStringNotContainsString('<script>', $html);
        $this->assertStringNotContainsString('Laravel', $html);
        // Anything else the framework sends also comes from Najem.
        $this->assertSame('noreply@najemai.ae', config('mail.from.address'));
    }
}

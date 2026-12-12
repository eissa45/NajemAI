<?php

namespace App\Services\Automations;

use App\Models\Booking;
use App\Models\BookingType;
use App\Models\Doc;
use App\Models\Project;
use App\Models\Recording;
use App\Models\Task;
use App\Models\Transcript;
use App\Models\User;
use App\Models\WorkspaceAutomation;
use App\Models\WorkspaceAutomationRun;
use App\Models\WorkspaceLink;
use App\Services\Cost\CostScope;
use App\Services\Docs\ArabicText;
use App\Services\Notifications\Notifier;
use App\Services\Projects\ProjectService;
use App\Services\Tools\Registry\ToolContext;
use App\Services\Tools\Registry\ToolRegistry;
use App\Services\Workspace\Workspace;
use App\Services\Workspace\WorkspaceEvents;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Throwable;

/**
 * Runs the six automations. Every action goes through the tool registry (permission, cost class,
 * limits, audit row with source "automation"), and a zero-API automation runs inside
 * CostScope::zeroApi, so a paid call is refused on the server, never attempted.
 * One run per automation and event: a retried queue job finds the run and stops.
 */
final class AutomationRunner
{
    private array $steps = [];

    private array $created = [];

    public function __construct(private readonly ToolRegistry $tools, private readonly Notifier $notifier, private readonly ProjectService $projects) {}

    public function run(WorkspaceAutomation $automation, Workspace $ws, string $trigger, array $payload): ?WorkspaceAutomationRun
    {
        $dedupe = $trigger.':'.substr(sha1(json_encode($payload)), 0, 24);
        try {
            $run = WorkspaceAutomationRun::query()->create(['automation_id' => $automation->id, 'workspace_id' => $ws->id, 'trigger' => $trigger, 'dedupe_key' => $dedupe, 'status' => 'running']);
        } catch (UniqueConstraintViolationException) {
            return null;
        }
        $this->steps = [];
        $this->created = [];
        $started = hrtime(true);
        $ctx = new ToolContext($ws, 'automation', null, $automation->id);
        $work = fn () => match ($automation->key) {
            'meeting_minutes' => $this->meetingMinutes($ctx, $automation, $payload),
            'booking_brief' => $this->bookingBrief($ctx, $automation, $trigger, $payload),
            'doc_to_media' => $this->docToMedia($ctx, $automation, $trigger, $payload),
            'project_followup' => $this->projectFollowup($ctx, $automation, $trigger, $payload),
            'voice_command' => $this->voiceCommand($ctx, $payload),
            'knowledge_index' => $this->knowledgeIndex($ctx, $payload),
        };
        $muted = WorkspaceEvents::$muted;
        WorkspaceEvents::$muted = true;
        try {
            $automation->zero_api ? app(CostScope::class)->zeroApi($work, 'automation:'.$automation->key) : $work();
            $failed = array_filter($this->steps, fn ($s) => ($s['status'] ?? '') === 'error');
            $status = $failed === [] ? 'completed' : ($this->created === [] ? 'failed' : 'partial');
            $run->update(['status' => $status, 'steps' => $this->steps, 'created' => $this->created, 'duration_ms' => (int) ((hrtime(true) - $started) / 1e6)]);
        } catch (Throwable $e) {
            report($e);
            $run->update(['status' => 'failed', 'steps' => $this->steps, 'created' => $this->created, 'error' => mb_substr(class_basename($e).': '.$e->getMessage(), 0, 300), 'duration_ms' => (int) ((hrtime(true) - $started) / 1e6)]);
        }
        WorkspaceEvents::$muted = $muted;
        $automation->update(['last_run_at' => now()]);

        return $run;
    }

    /** Calls a tool and records the step; returns its output (an error result is recorded, not thrown). */
    private function call(ToolContext $ctx, string $tool, array $input, string $label): array
    {
        $out = $this->tools->call($ctx, $tool, $input);
        $this->steps[] = ['step' => $label, 'tool' => $tool, 'status' => isset($out['error']) ? 'error' : 'ok', 'error' => $out['error'] ?? null, 'message' => $out['message_ar'] ?? null];
        foreach (['doc_id' => 'doc', 'task_id' => 'task', 'job_id' => 'job'] as $key => $type) {
            if (isset($out[$key])) {
                $this->created[] = ['type' => $type, 'id' => $out[$key], 'url' => $out['url'] ?? null];
            }
        }

        return $out;
    }

    private function skip(string $label, string $why): void
    {
        $this->steps[] = ['step' => $label, 'status' => 'skipped', 'message' => $why];
    }

    // 1. Recording → minutes + tasks.
    private function meetingMinutes(ToolContext $ctx, WorkspaceAutomation $a, array $p): void
    {
        $recording = Recording::query()->where('workspace_id', $ctx->workspace->id)->find($p['recording_id'] ?? 0);
        $transcript = $recording ? Transcript::query()->where('recording_id', $recording->id)->first() : null;
        if ($transcript === null || trim($transcript->text) === '') {
            $this->skip('محضر', 'لا يوجد نص في التفريغ.');

            return;
        }
        if (! empty($p['command'])) {
            $this->skip('محضر', 'تسجيل أمر صوتي، لا يحتاج محضراً.');

            return;
        }
        $day = CarbonImmutable::parse($recording->created_at)->setTimezone('Asia/Dubai');
        $summary = TextSignals::summary($transcript->text, 5);
        $decisions = TextSignals::decisions($transcript->text);
        $actions = array_slice(TextSignals::actions($transcript->text), 0, 25);
        $md = ["# محضر: {$recording->title}", '', 'التاريخ: '.$day->format('Y-m-d H:i').' — المدة: '.gmdate('H:i:s', (int) $transcript->duration), '', '## الملخص'];
        foreach ($summary as $s) {
            $md[] = '- '.$s;
        }
        $md[] = '';
        $md[] = '## القرارات';
        $md = array_merge($md, $decisions ? array_map(fn ($s) => '- '.$s, $decisions) : ['- لم تُرصد قرارات صريحة.']);
        $md[] = '';
        $md[] = '## المهام';
        $md = array_merge($md, $actions ? array_map(fn ($s) => '- [ ] '.$s, $actions) : ['- لم تُرصد مهام صريحة.']);
        $md[] = '';
        $md[] = '## النص الكامل';
        foreach ($transcript->segments as $seg) {
            $md[] = '**'.gmdate('i:s', (int) $seg['start']).'** '.$seg['text'];
        }
        $doc = $this->call($ctx, 'docs_create', ['title' => 'محضر: '.$recording->title, 'markdown' => implode("\n", $md), 'tags' => ['محضر']], 'إنشاء المحضر');
        if (isset($doc['doc_id'])) {
            $this->call($ctx, 'link_records', ['from_type' => 'doc', 'from_id' => $doc['doc_id'], 'to_type' => 'recording', 'to_id' => $recording->uuid], 'ربط المحضر بالتسجيل');
        }
        if (! ($a->settings['create_tasks'] ?? true)) {
            return;
        }
        foreach ($actions as $sentence) {
            $task = $this->call($ctx, 'task_create', array_filter([
                'title' => mb_substr($sentence, 0, 200),
                'project' => $a->settings['project'] ?? null,
                'assignee_id' => ($m = TextSignals::member($sentence, $ctx->workspace->memberIds)) ? (string) $m : null,
                'due_date' => TextSignals::dueDate($sentence, $day->startOfDay()),
                'description' => 'من تسجيل: '.$recording->title,
            ]), 'مهمة من المحضر');
            if (isset($task['task_id'])) {
                $this->call($ctx, 'link_records', ['from_type' => 'task', 'from_id' => $task['task_id'], 'to_type' => 'recording', 'to_id' => $recording->uuid], 'ربط المهمة بالتسجيل');
            }
        }
        $this->notifier->notify($ctx->workspace->id, $recording->user_id, 'automation.minutes', 'المحضر جاهز: '.$recording->title,
            count($actions).' مهمة من الاجتماع', isset($doc['doc_id']) ? '/docs/'.$doc['doc_id'] : null, dedupe: 'minutes:'.$recording->id);
    }

    // 2. Booking → meeting file.
    private function bookingBrief(ToolContext $ctx, WorkspaceAutomation $a, string $trigger, array $p): void
    {
        $booking = Booking::query()->where('workspace_id', $ctx->workspace->id)->find($p['booking_id'] ?? 0);
        if ($booking === null) {
            return;
        }
        $type = BookingType::query()->find($booking->booking_type_id);
        $tz = $type?->timezone ?? 'Asia/Dubai';
        $local = $booking->starts_at->setTimezone($tz);
        $existing = WorkspaceLink::query()->where(['from_type' => 'booking', 'from_id' => $booking->id, 'to_type' => 'doc'])->value('to_id');
        $existingDoc = $existing ? Doc::query()->find($existing) : null;

        if ($trigger !== 'booking.created') {
            if ($existingDoc) {
                $note = $trigger === 'booking.cancelled'
                    ? '> أُلغي الموعد'.($booking->cancel_reason ? ': '.$booking->cancel_reason : '.')
                    : '> نُقل الموعد إلى '.$local->format('Y-m-d H:i')." ($tz)";
                $this->call($ctx, 'docs_update', ['doc_id' => $existingDoc->uuid, 'append_markdown' => $note], 'تحديث ملف الاجتماع');
            } else {
                $this->skip('ملف الاجتماع', 'لا يوجد ملف لهذا الحجز.');
            }

            return;
        }
        $history = Booking::query()->where('workspace_id', $ctx->workspace->id)->where('id', '!=', $booking->id)
            ->where(fn ($q) => $booking->guest_email ? $q->where('guest_email', $booking->guest_email) : $q->where('guest_name', $booking->guest_name))
            ->latest('starts_at')->limit(5)->get();
        $related = $this->tools->call($ctx, 'docs_search', ['query' => $booking->guest_name, 'limit' => 5])['results'] ?? [];

        $md = ['# ملف اجتماع: '.$booking->guest_name, '', '| البند | التفاصيل |', '|---|---|',
            '| الموعد | '.$local->format('Y-m-d H:i')." ($tz) |", '| النوع | '.($type?->title ?? '').' |',
            '| المدة | '.($type?->duration_minutes ?? '').' دقيقة |', '| المكان | '.($type?->location ?: $type?->location_type).' |',
            '| الضيف | '.$booking->guest_name.' |', '| البريد | '.($booking->guest_email ?? '—').' |', '| الهاتف | '.($booking->guest_phone ?? '—').' |', ''];
        if ($booking->notes) {
            $md[] = '## ملاحظات الضيف';
            $md[] = $booking->notes;
            $md[] = '';
        }
        foreach ((array) $booking->answers as $i => $answer) {
            $md[] = '- **'.($type?->questions[$i] ?? 'سؤال').'**: '.$answer;
        }
        $md[] = '## مواعيد سابقة مع الضيف';
        $md = array_merge($md, $history->isEmpty() ? ['- لا توجد.'] : $history->map(fn ($b) => '- '.$b->starts_at->setTimezone($tz)->format('Y-m-d H:i').' — '.($b->status === 'cancelled' ? 'ملغى' : 'مؤكد'))->all());
        $md[] = '';
        $md[] = '## مستندات ذات صلة';
        $md = array_merge($md, $related ? array_map(fn ($r) => '- ['.$r['title'].'](/docs/'.$r['doc_id'].')', $related) : ['- لا توجد.']);
        $md = array_merge($md, ['', '## جدول الأعمال', '- [ ] الترحيب والتعريف', '- [ ] الهدف من الاجتماع', '- [ ] النقاط الرئيسية', '- [ ] الخطوات التالية والمسؤوليات', '', '## الملاحظات أثناء الاجتماع', '']);

        $doc = $this->call($ctx, 'docs_create', ['title' => 'اجتماع: '.$booking->guest_name.' — '.$local->format('Y-m-d H:i'), 'markdown' => implode("\n", $md), 'tags' => ['اجتماع'], 'booking_id' => $booking->uuid], 'إنشاء ملف الاجتماع');
        if (($a->settings['prep_task'] ?? true) && isset($doc['doc_id'])) {
            $due = $local->subDay()->toDateString() >= now($tz)->toDateString() ? $local->subDay()->toDateString() : $local->toDateString();
            $task = $this->call($ctx, 'task_create', ['title' => 'التحضير لاجتماع '.$booking->guest_name, 'assignee_id' => (string) $booking->host_id, 'due_date' => $due,
                'description' => 'ملف الاجتماع: /docs/'.$doc['doc_id']], 'مهمة التحضير');
            if (isset($task['task_id'])) {
                $this->call($ctx, 'link_records', ['from_type' => 'task', 'from_id' => $task['task_id'], 'to_type' => 'booking', 'to_id' => $booking->uuid], 'ربط المهمة بالحجز');
            }
        }
    }

    // 3. Document → audio and visual content.
    private function docToMedia(ToolContext $ctx, WorkspaceAutomation $a, string $trigger, array $p): void
    {
        $doc = Doc::query()->where('workspace_id', $ctx->workspace->id)->find($p['doc_id'] ?? 0);
        if ($doc === null) {
            return;
        }
        $tag = (string) ($a->settings['tag'] ?? 'للنشر');
        if ($trigger === 'doc.saved' && ! in_array($tag, $doc->tags ?? [], true)) {
            $this->skip('محتوى', 'المستند لا يحمل الوسم «'.$tag.'».');

            return;
        }
        $this->call($ctx, 'voice_speak', ['doc_id' => $doc->uuid, 'voice' => $a->settings['voice'] ?? 'ar'], 'قراءة المستند بالصوت');
        if ($a->settings['image'] ?? false) {
            $this->call($ctx, 'media_generate', ['kind' => 'image', 'aspect' => 'landscape',
                'prompt' => 'Editorial cover illustration for an article titled: '.$doc->title.'. Clean, modern, no text.'], 'غلاف مصوّر');
        }
    }

    // 4. Project follow-up.
    private function projectFollowup(ToolContext $ctx, WorkspaceAutomation $a, string $trigger, array $p): void
    {
        $ws = $ctx->workspace;
        $today = CarbonImmutable::now('Asia/Dubai')->startOfDay();
        if ($trigger === 'task.changed') {
            $task = Task::query()->where('workspace_id', $ws->id)->find($p['task_id'] ?? 0);
            if ($task && $task->status === 'done' && $task->project_id
                && ! Task::query()->where('project_id', $task->project_id)->whereIn('status', Task::OPEN)->exists()) {
                $project = Project::query()->find($task->project_id);
                $to = $project->lead_id ?? $project->created_by;
                $this->notifier->notify($ws->id, $to, 'project.all_done', 'اكتملت كل مهام المشروع: '.$project->name, 'يمكنك إغلاق المشروع.', '/projects/'.$project->uuid, dedupe: 'project-done:'.$project->id.':'.$today->toDateString());
                $this->steps[] = ['step' => 'اكتمال المشروع', 'status' => 'ok'];
            }

            return;
        }
        $open = Task::query()->where('workspace_id', $ws->id)->whereIn('status', Task::OPEN)->whereNotNull('due_date')
            ->where('due_date', '<=', $today->addDay()->toDateString())->get();
        $sent = 0;
        foreach ($open as $task) {
            $late = $task->due_date->lt($today);
            $to = $task->assignee_id ?? $task->created_by;
            if (! $ws->hasMember((int) $to)) {
                continue;
            }
            $sent += $this->notifier->notify($ws->id, (int) $to, $late ? 'task.overdue' : 'task.due',
                ($late ? 'مهمة متأخرة: ' : 'مستحقة غداً: ').$task->title,
                $late ? 'متأخرة '.$task->due_date->diffInDays($today).' يوم' : null, '/projects/tasks/'.$task->uuid,
                dedupe: ($late ? 'overdue:' : 'due:').$task->id.':'.$today->toDateString()) ? 1 : 0;
        }
        $this->steps[] = ['step' => 'تنبيهات الاستحقاق', 'status' => 'ok', 'message' => "$sent تنبيه"];

        if ($today->dayOfWeek === (int) ($a->settings['report_weekday'] ?? 1)) {
            $md = ['# تقرير متابعة المشاريع — '.$today->toDateString(), ''];
            foreach (Project::query()->where('workspace_id', $ws->id)->where('status', 'active')->get() as $project) {
                $r = $this->projects->report($ws, $project);
                $md[] = '## '.$project->name;
                $md[] = '| المؤشر | القيمة |';
                $md[] = '|---|---|';
                $md[] = '| نسبة الإنجاز | '.$r['progress_percent'].'% |';
                $md[] = '| المهام | '.$r['total'].' |';
                $md[] = '| أُنجزت خلال 7 أيام | '.$r['completed_last_7_days'].' |';
                $md[] = '| متأخرة | '.count($r['overdue']).' |';
                foreach ($r['overdue'] as $o) {
                    $md[] = '- [ ] '.$o['title'].' — متأخرة '.$o['days_late'].' يوم'.($o['assignee'] ? ' ('.$o['assignee'].')' : '');
                }
                $md[] = '';
            }
            if (count($md) > 2) {
                $doc = $this->call($ctx, 'docs_create', ['title' => 'تقرير متابعة المشاريع — '.$today->toDateString(), 'markdown' => implode("\n", $md), 'tags' => ['تقرير أسبوعي']], 'التقرير الأسبوعي');
                if (isset($doc['doc_id'])) {
                    $this->notifier->notify($ws->id, $ws->id, 'project.weekly', 'تقرير المتابعة الأسبوعي جاهز', null, '/docs/'.$doc['doc_id'], dedupe: 'weekly:'.$today->toDateString());
                }
            }
        }
    }

    // 5. Voice command → action.
    private function voiceCommand(ToolContext $ctx, array $p): void
    {
        $text = trim((string) ($p['text'] ?? ''));
        $f = ArabicText::fold($text);
        $today = CarbonImmutable::now('Asia/Dubai')->startOfDay();
        $reply = null;
        $strip = fn (array $cues) => TextSignals::clean(preg_replace('/^.*?('.implode('|', array_map(fn ($c) => preg_quote($c, '/'), $cues)).')\s*(ب|عن|ان|أن)?\s*/u', '', $text, 1) ?? $text);

        if ($text === '') {
            $reply = 'لم يُسمع أمر.';
        } elseif (preg_match('/(مهمه|ذكرني|task|remind)/u', $f) && preg_match('/(انشي|اضف|سجل|ذكرني|create|add|remind)/u', $f)) {
            $title = $strip(['مهمة', 'مهمه', 'ذكرني', 'task', 'remind me to', 'remind me']);
            $out = $this->call($ctx, 'task_create', array_filter([
                'title' => mb_substr(TextSignals::withoutDates($title ?: $text) ?: $text, 0, 200),
                'assignee_id' => ($m = TextSignals::member($text, $ctx->workspace->memberIds)) ? (string) $m : 'me',
                'due_date' => TextSignals::dueDate($text, $today),
            ]), 'إنشاء مهمة');
            $reply = isset($out['task_id']) ? 'أُنشئت المهمة: '.$out['title'] : ($out['message_ar'] ?? 'تعذّر إنشاء المهمة.');
        } elseif (preg_match('/(ملاحظه|دون|اكتب|note)/u', $f)) {
            $body = $strip(['ملاحظة', 'ملاحظه', 'دوّن', 'دون', 'اكتب', 'note']);
            $out = $this->call($ctx, 'docs_create', ['title' => 'ملاحظة صوتية — '.$today->toDateString(), 'markdown' => $body ?: $text, 'tags' => ['ملاحظة صوتية']], 'حفظ ملاحظة');
            $reply = isset($out['doc_id']) ? 'حُفظت الملاحظة.' : ($out['message_ar'] ?? 'تعذّر حفظ الملاحظة.');
        } elseif (preg_match('/(مواعيد|موعد|اجتماعات|meetings|bookings|appointments)/u', $f)) {
            $out = $this->call($ctx, 'bookings_list', ['days' => str_contains($f, 'اليوم') || str_contains($f, 'today') ? 1 : 7], 'عرض المواعيد');
            $list = $out['bookings'] ?? [];
            $reply = $list === [] ? 'لا توجد مواعيد قادمة.' : 'مواعيدك: '.implode('؛ ', array_map(fn ($b) => $b['local'].' '.$b['guest'], array_slice($list, 0, 6)));
        } elseif (preg_match('/(متاخر|تقرير|تقدم|report|overdue|progress)/u', $f)) {
            $out = $this->call($ctx, 'project_report', [], 'تقرير التقدم');
            $reply = isset($out['progress_percent']) ? 'نسبة الإنجاز '.$out['progress_percent'].'%، والمتأخرة '.count($out['overdue'] ?? []).' مهمة.' : ($out['message_ar'] ?? 'تعذّر إعداد التقرير.');
        } elseif (preg_match('/(مهامي|مهام|tasks)/u', $f)) {
            $out = $this->call($ctx, 'tasks_list', ['view' => 'mine'], 'عرض مهامي');
            $list = $out['tasks'] ?? [];
            $reply = $list === [] ? 'لا توجد مهام مفتوحة لك.' : 'مهامك: '.implode('؛ ', array_map(fn ($t) => $t['title'].($t['due_date'] ? ' ('.$t['due_date'].')' : ''), array_slice($list, 0, 6)));
        } else {
            $reply = 'لم أفهم الأمر. جرّب: «أنشئ مهمة…»، «دوّن ملاحظة…»، «ما مهامي؟»، «مواعيد اليوم»، «تقرير التقدم».';
            $this->steps[] = ['step' => 'فهم الأمر', 'status' => 'skipped', 'message' => 'unrecognised'];
        }
        $this->created[] = ['type' => 'reply', 'text' => $reply, 'heard' => $text];
        $this->notifier->notify($ctx->workspace->id, $ctx->userId(), 'voice.reply', mb_substr($reply, 0, 190), '«'.mb_substr($text, 0, 150).'»', null);
    }

    // 6. Knowledge index update.
    private function knowledgeIndex(ToolContext $ctx, array $p): void
    {
        $ws = $ctx->workspace;
        if (isset($p['recording_id']) && empty($p['command'])) {
            // A transcript without a minutes document becomes searchable knowledge.
            $recording = Recording::query()->where('workspace_id', $ws->id)->find($p['recording_id']);
            $linked = $recording ? WorkspaceLink::query()->where(['from_type' => 'doc', 'to_type' => 'recording', 'to_id' => $recording->id])->exists() : true;
            if ($recording && ! $linked && ($t = Transcript::query()->where('recording_id', $recording->id)->first())) {
                $doc = $this->call($ctx, 'docs_create', ['title' => 'تفريغ: '.$recording->title, 'markdown' => $t->text, 'tags' => ['تفريغ']], 'إضافة التفريغ إلى المعرفة');
                if (isset($doc['doc_id'])) {
                    $this->call($ctx, 'link_records', ['from_type' => 'doc', 'from_id' => $doc['doc_id'], 'to_type' => 'recording', 'to_id' => $recording->uuid], 'ربط التفريغ');
                }
            }
        }
        // The index page: every document by tag, rebuilt (it is skipped itself).
        $index = Doc::query()->where('workspace_id', $ws->id)->where('source', 'automation')->where('title', 'فهرس المعرفة')->first();
        $docs = Doc::query()->where('workspace_id', $ws->id)->where('visibility', 'workspace')->when($index, fn ($q) => $q->where('id', '!=', $index->id))
            ->latest('updated_at')->limit(500)->get(['uuid', 'title', 'tags', 'updated_at']);
        $groups = [];
        foreach ($docs as $d) {
            foreach (($d->tags ?: ['بلا وسم']) as $tag) {
                $groups[$tag][] = '- ['.$d->title.'](/docs/'.$d->uuid.') — '.$d->updated_at->setTimezone('Asia/Dubai')->toDateString();
            }
        }
        ksort($groups);
        $md = ['# فهرس المعرفة', 'يُحدَّث تلقائياً. '.count($docs).' مستنداً.', ''];
        foreach ($groups as $tag => $lines) {
            $md[] = '## '.$tag;
            array_push($md, ...array_slice($lines, 0, 50));
            $md[] = '';
        }
        if ($index) {
            $this->call($ctx, 'docs_update', ['doc_id' => $index->uuid, 'replace_markdown' => implode("\n", $md)], 'تحديث الفهرس');
        } else {
            $this->call($ctx, 'docs_create', ['title' => 'فهرس المعرفة', 'markdown' => implode("\n", $md), 'tags' => ['فهرس']], 'إنشاء الفهرس');
        }
    }
}

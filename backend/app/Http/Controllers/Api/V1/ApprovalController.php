<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AutomationRun;
use App\Models\AutomationWorkflow;
use App\Models\NajemApiKey;
use App\Models\User;
use App\Services\ResultWebhook;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Runs that wait for approval (their amount is above the workflow's limit), listed, approved or
 * rejected by the account that owns the workflow, through a personal key (the public API or MCP).
 *
 * The BFF sends the key's owner and the key's id; the key's scopes are checked here again.
 * A run is decided once: repeating the same decision with the same idempotency key answers as
 * before and changes nothing; any other attempt on a decided or expired run is refused.
 * Every decision is written to najem_approval_audits: who, with which key, when, amount, workflow.
 */
class ApprovalController extends Controller
{
    public const AUDIT_TABLE = 'najem_approval_audits';

    public function __construct(private readonly ResultWebhook $webhook) {}

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'limit' => ['sometimes', 'integer', 'min:1', 'max:50'],
            'cursor' => ['sometimes', 'integer', 'min:1'],
        ]);
        [$user, , $refusal] = $this->actor($request, 'approvals:read');
        if ($refusal) {
            return $refusal;
        }
        $limit = (int) ($data['limit'] ?? 20);

        $runs = AutomationRun::query()
            ->with('workflow')
            ->where('status', AutomationRun::PENDING_APPROVAL)
            ->where('created_at', '>', now()->subDays($this->ttlDays()))
            ->whereIn('workflow_id', $this->ownedWorkflows($user, $request->boolean('admin'))->select('id'))
            ->when(isset($data['cursor']), fn (Builder $query) => $query->where('id', '<', (int) $data['cursor']))
            ->orderByDesc('id')
            ->limit($limit + 1)
            ->get();

        $more = $runs->count() > $limit;
        $page = $runs->take($limit);

        return response()->json([
            'approvals' => $page->map(fn (AutomationRun $run) => $this->row($run))->values(),
            'next_cursor' => $more ? $page->last()?->id : null,
        ]);
    }

    public function approve(Request $request, int $run): JsonResponse
    {
        return $this->decide($request, $run, AutomationRun::APPROVED);
    }

    public function reject(Request $request, int $run): JsonResponse
    {
        return $this->decide($request, $run, AutomationRun::REJECTED);
    }

    private function decide(Request $request, int $runId, string $outcome): JsonResponse
    {
        $data = $request->validate([
            'idempotency_key' => ['required', 'string', 'min:8', 'max:100', 'regex:/^[A-Za-z0-9._:-]+$/'],
            'note' => ['sometimes', 'nullable', 'string', 'max:500'],
            'reason' => ['sometimes', 'nullable', 'string', 'max:500'],
        ], [
            'idempotency_key.required' => 'أرسل idempotency_key: نص فريد لهذا القرار (8 إلى 100 حرف).',
            'idempotency_key.*' => 'idempotency_key نص من 8 إلى 100 حرف: أحرف إنجليزية وأرقام و . _ : - فقط.',
        ]);
        [$user, $key, $refusal] = $this->actor($request, 'approvals:write');
        if ($refusal) {
            return $refusal;
        }
        $admin = $request->boolean('admin');

        $result = DB::transaction(function () use ($runId, $outcome, $data, $user, $key, $admin) {
            $run = AutomationRun::query()
                ->whereKey($runId)
                ->whereIn('workflow_id', $this->ownedWorkflows($user, $admin)->select('id'))
                ->lockForUpdate()
                ->first();
            if (! $run) {
                return [404, ['message' => 'لم نجد طلب اعتماد بهذا الرقم في حسابك.']];
            }

            if (in_array($run->status, [AutomationRun::APPROVED, AutomationRun::REJECTED], true)) {
                if ($run->decision_idempotency_key === $data['idempotency_key'] && $run->status === $outcome) {
                    return [200, ['approval' => $this->row($run->load('workflow')), 'replayed' => true]];
                }

                return [409, ['message' => $run->status === AutomationRun::APPROVED
                    ? 'حُسم هذا الطلب مسبقاً: اعتُمد، ولا يمكن تغيير القرار.'
                    : 'حُسم هذا الطلب مسبقاً: رُفض، ولا يمكن تغيير القرار.', 'status' => $run->status]];
            }
            if ($run->status !== AutomationRun::PENDING_APPROVAL) {
                return [409, ['message' => 'هذا التشغيل لا ينتظر اعتماداً.', 'status' => $run->status]];
            }
            if ($run->created_at && $run->created_at->lte(now()->subDays($this->ttlDays()))) {
                return [409, ['message' => 'انتهت مهلة هذا الطلب ('.$this->ttlDays().' أيام)، فلا يمكن اعتماده أو رفضه. شغّل سير العمل من جديد.', 'status' => 'expired']];
            }

            $given = $data['note'] ?? $data['reason'] ?? null;
            $note = $given !== null ? trim((string) $given) : null;
            $run->update([
                'status' => $outcome,
                'decided_at' => now(),
                'decided_by' => $user->id,
                'decided_with_key' => $key->id,
                'decision_note' => $note !== '' ? $note : null,
                'decision_idempotency_key' => $data['idempotency_key'],
            ]);
            DB::table(self::AUDIT_TABLE)->insert([
                'run_id' => $run->id,
                'workflow_id' => $run->workflow_id,
                'user_id' => $user->id,
                'api_key_id' => $key->id,
                'action' => $outcome,
                'amount_aed' => $run->amount_aed,
                'idempotency_key' => $data['idempotency_key'],
                'note' => $note !== '' ? $note : null,
                'created_at' => now(),
            ]);

            return [200, ['approval' => $this->row($run->load('workflow')), 'replayed' => false, 'decided' => $run]];
        });

        [$status, $body] = $result;
        if (isset($body['decided'])) {
            $this->tellOwner($body['decided']);
            unset($body['decided']);
        }

        return response()->json($body, $status);
    }

    /**
     * The key's owner and the key itself, or a refusal. The key must be live, belong to the account
     * and allow the scope.
     *
     * @return array{0: ?User, 1: ?NajemApiKey, 2: ?JsonResponse}
     */
    private function actor(Request $request, string $scope): array
    {
        $data = $request->validate([
            'user_id' => ['required', 'integer', 'min:1'],
            'key_id' => ['required', 'integer', 'min:1'],
            'admin' => ['sometimes', 'boolean'],
        ]);
        $user = User::query()->find((int) $data['user_id']);
        $key = NajemApiKey::query()->whereKey((int) $data['key_id'])->where('user_id', (int) $data['user_id'])->whereNull('revoked_at')->first();
        if (! $user || ! $key) {
            return [null, null, response()->json(['message' => 'مفتاح نجم غير صحيح أو أُلغي.'], 401)];
        }
        if (! $key->allows($scope)) {
            $message = $scope === 'approvals:write'
                ? 'هذا المفتاح لا يملك صلاحية الاعتماد أو الرفض. أنشئ مفتاحاً بصلاحية «تشغيل واعتماد» من الإعدادات ← طريقة ربط نجم.'
                : 'هذا المفتاح لا يملك صلاحية قراءة طلبات الاعتماد.';

            return [null, null, response()->json(['message' => $message, 'scope' => $scope], 403)];
        }

        return [$user, $key, null];
    }

    /** The same workflows the account sees in its list: its own, and an admin's system ones. */
    private function ownedWorkflows(User $user, bool $admin): Builder
    {
        $isAdmin = $admin && ($user->role ?? 'user') === 'admin';

        return AutomationWorkflow::query()->where(function (Builder $query) use ($user, $isAdmin) {
            $query->where('user_id', $user->id);
            if ($isAdmin) {
                $query->orWhereNull('user_id');
            }
        });
    }

    private function ttlDays(): int
    {
        return max(1, (int) config('najem_orchestrator.approval_ttl_days', 7));
    }

    private function row(AutomationRun $run): array
    {
        $workflow = $run->workflow;
        $amount = $run->amount_aed !== null ? (float) $run->amount_aed : null;
        $limit = (int) ($workflow?->threshold_aed ?? 0);
        $name = (string) ($workflow?->name ?? '');
        $shown = $amount !== null ? number_format($amount, 2) : '—';
        $status = match ($run->status) {
            AutomationRun::PENDING_APPROVAL => 'pending',
            default => $run->status,
        };

        return [
            'approval_id' => $run->id,
            'run_id' => $run->id,
            'workflow_id' => $run->workflow_id,
            'workflow_name' => $name,
            'amount_aed' => $amount,
            'currency' => 'AED',
            'limit_aed' => $limit,
            'summary_ar' => "تشغيل «{$name}» بمبلغ {$shown} درهم، فوق حد الاعتماد ".number_format($limit).' درهم.',
            'summary_en' => "Run of “{$name}” for AED {$shown}, above the approval limit of AED ".number_format($limit).'.',
            'requested_at' => $run->created_at?->toIso8601String(),
            'expires_at' => $run->created_at?->copy()->addDays($this->ttlDays())->toIso8601String(),
            'status' => $status,
            'decided_at' => $run->decided_at?->toIso8601String(),
            'note' => $run->decision_note,
        ];
    }

    /** Posts the decision to the owner's receiving address, when one is saved. */
    private function tellOwner(AutomationRun $run): void
    {
        $owner = $run->workflow?->user_id ? User::query()->find($run->workflow->user_id) : null;
        if (! $owner?->najem_webhook_url) {
            return;
        }
        $this->webhook->deliver($owner, $run->status === AutomationRun::APPROVED ? 'run.approved' : 'run.rejected', [
            'workflow' => ['id' => $run->workflow_id, 'name' => $run->workflow?->name],
            'run' => ['id' => $run->id, 'status' => $run->status, 'amount_aed' => $run->amount_aed, 'decided_at' => $run->decided_at?->toIso8601String()],
        ]);
    }
}

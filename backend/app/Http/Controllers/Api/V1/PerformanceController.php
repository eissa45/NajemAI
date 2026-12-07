<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AutomationWorkflow;
use App\Models\ChatLog;
use App\Models\PurchaseInvoice;
use App\Services\AgentCatalogService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** Aggregate figures for the performance dashboard. No message or invoice content. */
class PerformanceController extends Controller
{
    public const WINDOWS = [7, 30, 90];

    public function __construct(private readonly AgentCatalogService $catalog) {}

    public function show(Request $request): JsonResponse
    {
        $data = $request->validate(['days' => ['sometimes', 'integer', 'in:'.implode(',', self::WINDOWS)]]);
        $days = (int) ($data['days'] ?? 30);
        $since = now()->startOfDay()->subDays($days - 1);

        $chats = ChatLog::query()->where('created_at', '>=', $since);
        $invoices = PurchaseInvoice::query()->where('created_at', '>=', $since);
        $workflows = AutomationWorkflow::query()->where('created_at', '>=', $since);

        $invoiceStatus = (clone $invoices)
            ->select('status', DB::raw('COUNT(*) as count'), DB::raw('COALESCE(SUM(grand_total), 0) as total'))
            ->groupBy('status')->get()->keyBy('status');
        $posted = (int) ($invoiceStatus[PurchaseInvoice::STATUS_POSTED]->count ?? 0);
        $rejected = (int) ($invoiceStatus[PurchaseInvoice::STATUS_REJECTED]->count ?? 0);
        $pending = (int) ($invoiceStatus[PurchaseInvoice::STATUS_PENDING_APPROVAL]->count ?? 0);

        $chatCount = (clone $chats)->count();
        $answeredByModel = (clone $chats)->where('provider', '!=', ChatLog::PROVIDER_EXTRACTIVE)->count();

        return response()->json([
            'generated_at' => now()->toIso8601String(),
            'days' => $days,
            'series' => $this->series($since, $days, [
                'chats' => clone $chats,
                'workflows' => clone $workflows,
                'invoices' => clone $invoices,
            ]),
            'chat' => [
                'count' => $chatCount,
                'answered_by_model' => $answeredByModel,
                'avg_latency_ms' => (int) round((float) (clone $chats)->avg('latency_ms')),
                'legal' => (clone $chats)->where('legal_context', true)->count(),
                'masked' => (clone $chats)->where('masked', true)->count(),
                'with_files' => (clone $chats)->where('attachments', '>', 0)->count(),
                'by_provider' => $this->countBy(clone $chats, 'provider'),
                'by_depth' => $this->countBy(clone $chats, 'depth'),
                'by_mode' => $this->countBy(clone $chats, 'mode'),
            ],
            'invoices' => [
                'count' => $posted + $rejected + $pending,
                'posted' => $posted,
                'rejected' => $rejected,
                'pending' => $pending,
                'posted_total' => number_format((float) ($invoiceStatus[PurchaseInvoice::STATUS_POSTED]->total ?? 0), 2, '.', ''),
                'escalated' => (clone $invoices)->whereNotNull('escalation_status')->count(),
            ],
            'workflows' => [
                'count' => (clone $workflows)->count(),
                'legal' => (clone $workflows)->where('legal_context', true)->count(),
                'by_engine' => $this->countBy(clone $workflows, 'engine'),
            ],
            'top_agents' => $this->topAgents(clone $chats, clone $workflows),
        ]);
    }

    /** @return array<string, int> */
    private function countBy(Builder $query, string $column): array
    {
        return $query->select($column, DB::raw('COUNT(*) as count'))->groupBy($column)
            ->pluck('count', $column)->map(fn ($c) => (int) $c)->all();
    }

    /**
     * Daily counts, oldest first, with empty days filled in.
     *
     * @param  array<string, Builder>  $queries
     * @return list<array<string, int|string>>
     */
    private function series(Carbon $since, int $days, array $queries): array
    {
        $counts = [];
        foreach ($queries as $key => $query) {
            $counts[$key] = $query->select(DB::raw('DATE(created_at) as day'), DB::raw('COUNT(*) as count'))
                ->groupBy('day')->pluck('count', 'day')->all();
        }

        $out = [];
        for ($i = 0; $i < $days; $i++) {
            $day = $since->copy()->addDays($i)->toDateString();
            $row = ['day' => $day];
            foreach (array_keys($queries) as $key) {
                $row[$key] = (int) ($counts[$key][$day] ?? 0);
            }
            $out[] = $row;
        }

        return $out;
    }

    /** @return list<array{id: string, name: string, company: string|null, count: int}> */
    private function topAgents(Builder $chats, Builder $workflows): array
    {
        $tally = [];
        foreach ([$chats->latest('id')->limit(2000)->pluck('agents'), $workflows->latest('id')->limit(2000)->pluck('agents')] as $lists) {
            foreach ($lists as $agents) {
                foreach ((array) $agents as $agent) {
                    $id = is_array($agent) ? ($agent['id'] ?? null) : $agent;
                    if (is_string($id)) {
                        $tally[$id] = ($tally[$id] ?? 0) + 1;
                    }
                }
            }
        }
        arsort($tally);

        $out = [];
        foreach (array_slice($tally, 0, 8, true) as $id => $count) {
            $agent = $this->catalog->find($id);
            $out[] = ['id' => $id, 'name' => $agent['name_ar'] ?? $id, 'company' => $agent['company'] ?? null, 'count' => $count];
        }

        return $out;
    }
}

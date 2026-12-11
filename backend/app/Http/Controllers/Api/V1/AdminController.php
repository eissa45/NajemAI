<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AutomationWorkflow;
use App\Models\PurchaseInvoice;
use App\Services\AgentCatalogService;
use App\Services\PrivacyGuardService;
use App\Services\WhatsAppEscalationService;
use App\Services\ZohoBooks;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Read and decide endpoints for the administrator dashboard. Reached only through the Next.js
 * BFF, which checks the admin session before forwarding with the orchestrator token.
 */
class AdminController extends Controller
{
    private const STATUSES = [
        PurchaseInvoice::STATUS_POSTED,
        PurchaseInvoice::STATUS_PENDING_APPROVAL,
        PurchaseInvoice::STATUS_REJECTED,
    ];

    // Workflows scanned for the "most used agents" ranking.
    private const AGENT_USAGE_WINDOW = 1000;

    public function __construct(
        private readonly AgentCatalogService $catalog,
        private readonly PrivacyGuardService $privacy,
        private readonly WhatsAppEscalationService $whatsapp,
        private readonly ZohoBooks $zoho,
    ) {}

    public function overview(): JsonResponse
    {
        $byStatus = PurchaseInvoice::query()
            ->select('status', DB::raw('COUNT(*) as count'), DB::raw('COALESCE(SUM(grand_total), 0) as total'))
            ->groupBy('status')
            ->get()
            ->keyBy('status');

        $invoiceStatus = [];
        foreach (self::STATUSES as $status) {
            $invoiceStatus[$status] = [
                'count' => (int) ($byStatus[$status]->count ?? 0),
                'total' => number_format((float) ($byStatus[$status]->total ?? 0), 2, '.', ''),
            ];
        }

        $escalations = PurchaseInvoice::query()
            ->whereNotNull('escalation_status')
            ->select('escalation_status', DB::raw('COUNT(*) as count'))
            ->groupBy('escalation_status')
            ->pluck('count', 'escalation_status')
            ->map(fn ($count) => (int) $count);

        $engines = AutomationWorkflow::query()
            ->select('engine', DB::raw('COUNT(*) as count'))
            ->groupBy('engine')
            ->pluck('count', 'engine')
            ->map(fn ($count) => (int) $count);

        return response()->json([
            'generated_at' => now()->toIso8601String(),
            'invoices' => [
                'count' => array_sum(array_column($invoiceStatus, 'count')),
                'by_status' => $invoiceStatus,
                'escalations' => [
                    'sent' => $escalations['sent'] ?? 0,
                    'not_configured' => $escalations['not_configured'] ?? 0,
                    'failed' => $escalations['failed'] ?? 0,
                ],
                'pending' => PurchaseInvoice::where('status', PurchaseInvoice::STATUS_PENDING_APPROVAL)
                    ->oldest()->limit(20)->get()->map(fn (PurchaseInvoice $i) => $this->invoiceRow($i)),
                'recent' => PurchaseInvoice::latest('id')->limit(8)->get()->map(fn (PurchaseInvoice $i) => $this->invoiceRow($i)),
            ],
            'workflows' => [
                'count' => (int) $engines->sum(),
                'by_engine' => $engines,
                'legal' => AutomationWorkflow::where('legal_context', true)->count(),
                'recent' => AutomationWorkflow::latest('id')->limit(8)->get()->map(fn (AutomationWorkflow $w) => $this->workflowRow($w)),
                'top_agents' => $this->topAgents(),
            ],
            'system' => [
                'catalog_agents' => count($this->catalog->agents()),
                'approval_threshold_aed' => (int) config('najem_orchestrator.approval_threshold_aed', 50000),
                'whatsapp_configured' => $this->whatsapp->configured(),
            ],
        ]);
    }

    public function invoices(Request $request): JsonResponse
    {
        $data = $request->validate([
            'status' => ['sometimes', 'nullable', 'in:'.implode(',', self::STATUSES)],
            'q' => ['sometimes', 'nullable', 'string', 'max:64'],
            'page' => ['sometimes', 'integer', 'min:1'],
        ]);

        $page = PurchaseInvoice::query()
            ->when($data['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->when($data['q'] ?? null, function ($query, $q) {
                $like = '%'.addcslashes($q, '%_\\').'%';
                $query->where(fn ($w) => $w->where('reference', 'like', $like)
                    ->orWhere('supplier_name', 'like', $like)
                    ->orWhere('supplier_trn', 'like', $like)
                    ->orWhere('invoice_number', 'like', $like));
            })
            ->latest('id')
            ->paginate(20);

        return response()->json([
            'data' => collect($page->items())->map(fn (PurchaseInvoice $i) => $this->invoiceRow($i)),
            'page' => $page->currentPage(),
            'last_page' => $page->lastPage(),
            'total' => $page->total(),
        ]);
    }

    public function invoice(string $reference): JsonResponse
    {
        $invoice = PurchaseInvoice::with('lineItems')->where('reference', $reference)->firstOrFail();

        return response()->json($this->invoiceRow($invoice) + [
            'po_reference' => $invoice->po_reference,
            'notes' => $invoice->notes_masked,
            'ledger_entries' => $invoice->ledger_entries,
            'lines' => $invoice->lineItems->map(fn ($line) => [
                'position' => $line->position,
                'description' => $line->description,
                'quantity' => (string) $line->quantity,
                'unit_price' => (string) $line->unit_price,
                'taxable' => (bool) $line->taxable,
                'total' => (string) $line->total,
            ]),
        ]);
    }

    public function workflows(Request $request): JsonResponse
    {
        $request->validate(['page' => ['sometimes', 'integer', 'min:1']]);
        $page = AutomationWorkflow::latest('id')->paginate(20);

        return response()->json([
            'data' => collect($page->items())->map(fn (AutomationWorkflow $w) => $this->workflowRow($w)),
            'page' => $page->currentPage(),
            'last_page' => $page->lastPage(),
            'total' => $page->total(),
        ]);
    }

    public function approve(Request $request, string $reference): JsonResponse
    {
        $data = $request->validate(['note' => ['sometimes', 'nullable', 'string', 'max:500']]);

        return $this->decide($reference, PurchaseInvoice::STATUS_POSTED, $data['note'] ?? null);
    }

    public function reject(Request $request, string $reference): JsonResponse
    {
        $data = $request->validate(
            ['note' => ['required', 'string', 'min:3', 'max:500']],
            ['note.required' => 'اكتب سبب الرفض.', 'note.min' => 'اكتب سبب الرفض.'],
        );

        return $this->decide($reference, PurchaseInvoice::STATUS_REJECTED, $data['note']);
    }

    private function decide(string $reference, string $status, ?string $note): JsonResponse
    {
        $invoice = DB::transaction(function () use ($reference, $status, $note) {
            $invoice = PurchaseInvoice::where('reference', $reference)->lockForUpdate()->firstOrFail();
            if ($invoice->status !== PurchaseInvoice::STATUS_PENDING_APPROVAL) {
                return null;
            }
            $invoice->update([
                'status' => $status,
                'decided_at' => now(),
                // The note is free text: it goes through the same mask as everything else stored.
                'decision_note' => filled($note) ? $this->privacy->mask($note) : null,
            ]);

            return $invoice;
        });

        if (! $invoice) {
            return response()->json(['message' => 'تم البت في هذه الفاتورة مسبقاً.'], 409);
        }
        // An approved invoice joins the books, so it goes to the account's Zoho Books too.
        $this->zoho->push($invoice);

        return response()->json($this->invoiceRow($invoice));
    }

    /** @return array<string, mixed> */
    private function invoiceRow(PurchaseInvoice $invoice): array
    {
        return [
            'reference' => $invoice->reference,
            'supplier_name' => $invoice->supplier_name,
            'supplier_trn' => $invoice->supplier_trn,
            'invoice_number' => $invoice->invoice_number,
            'invoice_date' => $invoice->invoice_date?->toDateString(),
            'grand_total' => (string) $invoice->grand_total,
            'vat_total' => (string) $invoice->vat_total,
            'threshold_aed' => $invoice->threshold_aed,
            'decision' => $invoice->decision,
            'status' => $invoice->status,
            'escalation_status' => $invoice->escalation_status,
            'decided_at' => $invoice->decided_at?->toIso8601String(),
            'decision_note' => $invoice->decision_note,
            'created_at' => $invoice->created_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    private function workflowRow(AutomationWorkflow $workflow): array
    {
        return [
            'id' => $workflow->id,
            'prompt' => $workflow->prompt_masked,
            'engine' => $workflow->engine,
            'engine_model' => $workflow->engine_model,
            'legal_context' => $workflow->legal_context,
            'agents' => collect($workflow->agents ?? [])->map(fn (string $id) => [
                'id' => $id,
                'name_ar' => $this->catalog->find($id)['name_ar'] ?? $id,
            ])->values(),
            'status' => $workflow->status,
            'created_at' => $workflow->created_at?->toIso8601String(),
        ];
    }

    /** @return list<array<string, mixed>> */
    private function topAgents(): array
    {
        $counts = [];
        AutomationWorkflow::latest('id')->limit(self::AGENT_USAGE_WINDOW)->get(['agents'])->pluck('agents')
            ->each(function ($agents) use (&$counts) {
                foreach ((array) $agents as $id) {
                    $counts[$id] = ($counts[$id] ?? 0) + 1;
                }
            });
        arsort($counts);

        return collect(array_slice($counts, 0, 8, true))->map(function (int $count, string $id) {
            $agent = $this->catalog->find($id);

            return ['id' => $id, 'name_ar' => $agent['name_ar'] ?? $id, 'company' => $agent['company'] ?? null, 'count' => $count];
        })->values()->all();
    }
}

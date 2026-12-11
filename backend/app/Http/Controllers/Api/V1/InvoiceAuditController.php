<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\PurchaseInvoice;
use App\Services\InvoiceCalculator;
use App\Services\PlanLimits;
use App\Services\PrivacyGuardService;
use App\Services\WhatsAppEscalationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use LogicException;

class InvoiceAuditController extends Controller
{
    // Placeholder chart of accounts; replace the codes with the company's own.
    private const ACCOUNT_EXPENSE = ['code' => '5100', 'name_ar' => 'المشتريات والمصروفات'];

    private const ACCOUNT_VAT_INPUT = ['code' => '1410', 'name_ar' => 'ضريبة القيمة المضافة على المدخلات القابلة للاسترداد'];

    private const ACCOUNT_PAYABLE = ['code' => '2100', 'name_ar' => 'الذمم الدائنة — الموردون'];

    public function __construct(
        private readonly PrivacyGuardService $privacy,
        private readonly WhatsAppEscalationService $whatsapp,
        private readonly PlanLimits $limits,
    ) {}

    public function recalculate(Request $request): JsonResponse
    {
        $data = $request->validate($this->lineRules() + [
            'threshold_aed' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100000000'],
        ]);

        return response()->json($this->calculator()->calculate(
            $data['lines'],
            isset($data['threshold_aed']) ? (int) $data['threshold_aed'] : null,
        ));
    }

    public function postLedger(Request $request): JsonResponse
    {
        $data = $request->validate($this->lineRules() + [
            'invoice.supplier_name' => ['required', 'string', 'max:255'],
            'invoice.supplier_trn' => ['required', 'string', 'regex:/^\d{15}$/'],
            'invoice.invoice_number' => ['required', 'string', 'max:64'],
            'invoice.invoice_date' => ['nullable', 'date'],
            'invoice.po_reference' => ['nullable', 'string', 'max:64'],
            'invoice.notes' => ['nullable', 'string', 'max:2000'],
            // Set by the BFF from the session; the plan's monthly limit is counted against it.
            'user_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ], [
            'invoice.supplier_trn.regex' => 'الرقم الضريبي للمورد يجب أن يتكون من 15 رقماً.',
        ]);

        $header = $data['invoice'];
        $user = $this->limits->userOf($data['user_id'] ?? null);
        // A duplicate is looked for only among this account's own invoices (its plan's team), so
        // one organisation never learns what another has posted. The number is stored masked.
        $account = $this->limits->accountIds($user);
        $duplicate = PurchaseInvoice::query()
            ->where('supplier_trn', $header['supplier_trn'])
            ->where('invoice_number', $this->privacy->mask($header['invoice_number']))
            ->when(
                $account === [],
                fn ($query) => $query->whereNull('user_id'),
                fn ($query) => $query->whereIn('user_id', $account),
            )
            ->first(['reference', 'status']);
        if ($duplicate) {
            $message = match ($duplicate->status) {
                PurchaseInvoice::STATUS_REJECTED => 'رفضت الإدارة هذه الفاتورة سابقاً.',
                PurchaseInvoice::STATUS_PENDING_APPROVAL => 'هذه الفاتورة بانتظار اعتماد الإدارة.',
                default => 'هذه الفاتورة مرحّلة مسبقاً.',
            };

            return response()->json(['message' => $message, 'reference' => $duplicate->reference], 409);
        }

        if ($refusal = $this->limits->invoiceRefusal($user)) {
            return response()->json(['message' => $refusal, 'limit' => 'invoices'], 403);
        }

        // Totals are always recomputed here; whatever the browser displayed is not trusted.
        $totals = $this->calculator()->calculate($data['lines']);
        $escalate = $totals['decision'] === InvoiceCalculator::ESCALATE_WHATSAPP;
        $ledger = $this->ledgerEntries($totals);

        $invoice = DB::transaction(function () use ($header, $totals, $escalate, $ledger, $user) {
            $invoice = PurchaseInvoice::create([
                'supplier_name' => $this->privacy->mask($header['supplier_name']),
                'supplier_trn' => $header['supplier_trn'],
                'invoice_number' => $this->privacy->mask($header['invoice_number']),
                'invoice_date' => $header['invoice_date'] ?? null,
                'po_reference' => isset($header['po_reference']) ? $this->privacy->mask($header['po_reference']) : null,
                'currency' => 'AED',
                'subtotal' => $totals['subtotal'],
                'vat_total' => $totals['vat_total'],
                'grand_total' => $totals['grand_total'],
                'threshold_aed' => $totals['threshold_aed'],
                'decision' => $totals['decision'],
                'status' => $escalate ? PurchaseInvoice::STATUS_PENDING_APPROVAL : PurchaseInvoice::STATUS_POSTED,
                'ledger_entries' => $ledger,
                'notes_masked' => isset($header['notes']) ? $this->privacy->mask($header['notes']) : null,
            ]);
            $invoice->forceFill(['user_id' => $user?->id, 'reference' => sprintf('NJM-%s-%06d', now()->format('Ymd'), $invoice->id)])->save();

            foreach ($totals['lines'] as $position => $line) {
                $invoice->lineItems()->create([
                    'position' => $position + 1,
                    'description' => $this->privacy->mask($line['description']),
                ] + array_intersect_key($line, array_flip(['quantity', 'unit_price', 'taxable', 'net', 'vat', 'total'])));
            }

            return $invoice;
        });

        // Sent after the commit, so a slow or failing WhatsApp call never rolls back the books.
        // Plans without WhatsApp escalation leave the request for the administrators' panel.
        if ($escalate) {
            $invoice->update(['escalation_status' => $this->limits->whatsappAllowed($user)
                ? $this->whatsapp->escalate($invoice)
                : WhatsAppEscalationService::NOT_CONFIGURED]);
        }

        return response()->json([
            'reference' => $invoice->reference,
            'status' => $invoice->status,
            'decision' => $invoice->decision,
            'escalation_status' => $invoice->escalation_status,
            'totals' => $totals,
            'ledger_entries' => $ledger,
        ], 201);
    }

    /** @return array<string, list<string>> */
    private function lineRules(): array
    {
        return [
            'lines' => ['required', 'array', 'min:1', 'max:200'],
            'lines.*.description' => ['required', 'string', 'max:500'],
            'lines.*.quantity' => ['required', 'numeric', 'min:0', 'max:10000', 'decimal:0,3'],
            'lines.*.unit_price' => ['required', 'numeric', 'min:0', 'max:1000000', 'decimal:0,2'],
            'lines.*.taxable' => ['sometimes', 'boolean'],
        ];
    }

    private function calculator(): InvoiceCalculator
    {
        return new InvoiceCalculator(
            (int) config('najem_orchestrator.vat_rate_percent', 5),
            (int) config('najem_orchestrator.approval_threshold_aed', 50000),
        );
    }

    /**
     * Debit purchases and recoverable input VAT, credit the supplier's payable.
     *
     * @param  array<string, mixed>  $totals
     * @return list<array<string, mixed>>
     */
    private function ledgerEntries(array $totals): array
    {
        // Built in integer fils so the balance check is exact; amounts are rendered as strings.
        $rows = [[self::ACCOUNT_EXPENSE, $totals['subtotal_fils'], 0]];
        if ($totals['vat_total_fils'] > 0) {
            $rows[] = [self::ACCOUNT_VAT_INPUT, $totals['vat_total_fils'], 0];
        }
        $rows[] = [self::ACCOUNT_PAYABLE, 0, $totals['grand_total_fils']];

        if (array_sum(array_column($rows, 1)) !== array_sum(array_column($rows, 2))) {
            throw new LogicException('Ledger entries do not balance.');
        }

        return array_map(fn (array $row): array => $row[0] + [
            'debit' => InvoiceCalculator::aed($row[1]),
            'credit' => InvoiceCalculator::aed($row[2]),
        ], $rows);
    }
}

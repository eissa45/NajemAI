<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\PurchaseInvoice;
use App\Services\InvoiceCalculator;
use App\Services\PlanLimits;
use App\Services\PrivacyGuardService;
use App\Services\WhatsAppEscalationService;
use App\Services\ZohoBooks;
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

    // Sent invoices listed under the audit page.
    private const MINE_LIMIT = 100;

    public function __construct(
        private readonly PrivacyGuardService $privacy,
        private readonly WhatsAppEscalationService $whatsapp,
        private readonly PlanLimits $limits,
        private readonly ZohoBooks $zoho,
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
        $data = $request->validate($this->invoiceRules(), $this->invoiceMessages());

        $header = $data['invoice'];
        $user = $this->limits->userOf($data['user_id'] ?? null);
        if ($conflict = $this->duplicate($header, $user)) {
            return $conflict;
        }

        if ($refusal = $this->limits->invoiceRefusal($user)) {
            return response()->json(['message' => $refusal, 'limit' => 'invoices'], 403);
        }

        return $this->save(new PurchaseInvoice, $header, $data['lines'], $user, 201);
    }

    /**
     * The invoices this account sent, newest first, with their lines, for «الفواتير المرسلة».
     * Without an account there is nothing to list.
     */
    public function mine(Request $request): JsonResponse
    {
        $data = $request->validate(['user_id' => ['sometimes', 'nullable', 'integer', 'min:1']]);
        $user = $this->limits->userOf($data['user_id'] ?? null);
        if (! $user) {
            return response()->json(['invoices' => []]);
        }

        $invoices = PurchaseInvoice::with('lineItems')
            ->where('user_id', $user->id)
            ->latest('updated_at')
            ->latest('id')
            ->limit(self::MINE_LIMIT)
            ->get();

        return response()->json(['invoices' => $invoices->map(fn (PurchaseInvoice $invoice) => $this->summary($invoice))->values()]);
    }

    /** Takes a sent invoice back to edit it: out of the books and the approval queue until it is sent again. */
    public function withdraw(Request $request, string $reference): JsonResponse
    {
        $invoice = $this->owned($request, $reference);
        if (! $invoice) {
            return $this->notFound();
        }
        $invoice->update([
            'status' => PurchaseInvoice::STATUS_WITHDRAWN,
            'escalation_status' => null,
            'decided_at' => null,
            'decision_note' => null,
        ]);
        // Out of Najem's books, so out of Zoho Books too; the edited copy is sent again on resend.
        $this->zoho->remove($invoice);

        return response()->json($this->summary($invoice->load('lineItems')));
    }

    /** Sends an edited invoice again under the same reference; it does not count again towards the monthly limit. */
    public function resend(Request $request, string $reference): JsonResponse
    {
        $invoice = $this->owned($request, $reference);
        if (! $invoice) {
            return $this->notFound();
        }
        $data = $request->validate($this->invoiceRules(), $this->invoiceMessages());
        if ($conflict = $this->duplicate($data['invoice'], $this->limits->userOf($data['user_id'] ?? null), $invoice->id)) {
            return $conflict;
        }
        // A changed invoice replaces its old journal in Zoho Books rather than adding a second one.
        $this->zoho->remove($invoice);

        return $this->save($invoice, $data['invoice'], $data['lines'], $this->limits->userOf($data['user_id'] ?? null), 200);
    }

    /** Sends a posted invoice to Zoho Books now: a retry after a failure, or when automatic sending is off. */
    public function pushToZoho(Request $request, string $reference): JsonResponse
    {
        $invoice = $this->owned($request, $reference);
        if (! $invoice) {
            return $this->notFound();
        }
        if ($invoice->status !== PurchaseInvoice::STATUS_POSTED) {
            return response()->json(['message' => 'تُرسل إلى Zoho Books الفواتير المرحّلة فقط.'], 422);
        }
        if (! $this->zoho->connectionFor($this->limits->userOf($invoice->user_id))?->ready()) {
            return response()->json(['message' => 'اربط Zoho Books واختر المنشأة والحسابات أولاً من «طريقة ربط نجم».'], 422);
        }
        $this->zoho->push($invoice, force: true);

        return response()->json($this->summary($invoice->load('lineItems')));
    }

    /** Deletes a sent invoice from the account's list. It still counts towards this month's limit. */
    public function destroy(Request $request, string $reference): JsonResponse
    {
        $invoice = $this->owned($request, $reference);
        if (! $invoice) {
            return $this->notFound();
        }
        $invoice->delete();

        return response()->json(['deleted' => $reference]);
    }

    /**
     * Writes the invoice, its lines and its ledger entries, then escalates it when it is over the
     * threshold. Used for a new invoice and for one sent again after an edit.
     *
     * @param  array<string, mixed>  $header
     * @param  list<array<string, mixed>>  $lines
     */
    private function save(PurchaseInvoice $invoice, array $header, array $lines, ?\App\Models\User $user, int $status): JsonResponse
    {
        // Totals are always recomputed here; whatever the browser displayed is not trusted.
        $totals = $this->calculator()->calculate($lines);
        $escalate = $totals['decision'] === InvoiceCalculator::ESCALATE_WHATSAPP;
        $ledger = $this->ledgerEntries($totals);

        $invoice = DB::transaction(function () use ($invoice, $header, $totals, $escalate, $ledger, $user) {
            $resent = $invoice->exists;
            $invoice->fill([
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
                'escalation_status' => null,
                'decided_at' => null,
                'decision_note' => null,
                'ledger_entries' => $ledger,
                'notes_masked' => isset($header['notes']) ? $this->privacy->mask($header['notes']) : null,
            ])->save();
            if (! $resent) {
                $invoice->forceFill(['user_id' => $user?->id, 'reference' => sprintf('NJM-%s-%06d', now()->format('Ymd'), $invoice->id)])->save();
            }

            $invoice->lineItems()->delete();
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
        // A copy to Zoho Books when the account is connected; also after the commit, never rolling back.
        $this->zoho->push($invoice);

        return response()->json([
            'reference' => $invoice->reference,
            'status' => $invoice->status,
            'decision' => $invoice->decision,
            'escalation_status' => $invoice->escalation_status,
            'totals' => $totals,
            'ledger_entries' => $ledger,
            'zoho_status' => $invoice->zoho_status,
            'zoho_error' => $invoice->zoho_error,
        ], $status);
    }

    /**
     * A 409 when this supplier's invoice number is already on file (other than $except), or null.
     * A duplicate is looked for only among this account's own invoices (its plan's team), so one
     * organisation never learns what another has posted. The number is stored masked.
     */
    private function duplicate(array $header, ?\App\Models\User $user, ?int $except = null): ?JsonResponse
    {
        $account = $this->limits->accountIds($user);
        $duplicate = PurchaseInvoice::query()
            ->where('supplier_trn', $header['supplier_trn'])
            ->where('invoice_number', $this->privacy->mask($header['invoice_number']))
            ->when(
                $account === [],
                fn ($query) => $query->whereNull('user_id'),
                fn ($query) => $query->whereIn('user_id', $account),
            )
            ->when($except, fn ($query) => $query->whereKeyNot($except))
            ->first(['reference', 'status']);
        if (! $duplicate) {
            return null;
        }
        $message = match ($duplicate->status) {
            PurchaseInvoice::STATUS_REJECTED => 'رفضت الإدارة هذه الفاتورة سابقاً.',
            PurchaseInvoice::STATUS_PENDING_APPROVAL => 'هذه الفاتورة بانتظار اعتماد الإدارة.',
            PurchaseInvoice::STATUS_WITHDRAWN => 'هذه الفاتورة مسحوبة للتعديل. عدّلها وأعد إرسالها من «الفواتير المرسلة».',
            default => 'هذه الفاتورة مرحّلة مسبقاً.',
        };

        return response()->json(['message' => $message, 'reference' => $duplicate->reference], 409);
    }

    /** The account's own invoice by reference, or null: another account's invoice is never found. */
    private function owned(Request $request, string $reference): ?PurchaseInvoice
    {
        $user = $this->limits->userOf($request->validate(['user_id' => ['sometimes', 'nullable', 'integer', 'min:1']])['user_id'] ?? null);

        return $user ? PurchaseInvoice::where('reference', $reference)->where('user_id', $user->id)->first() : null;
    }

    private function notFound(): JsonResponse
    {
        return response()->json(['message' => 'لم نجد هذه الفاتورة في فواتيرك المرسلة.'], 404);
    }

    /** @return array<string, mixed> */
    private function summary(PurchaseInvoice $invoice): array
    {
        return [
            'reference' => $invoice->reference,
            'status' => $invoice->status,
            'decision' => $invoice->decision,
            'escalation_status' => $invoice->escalation_status,
            'decision_note' => $invoice->decision_note,
            'supplier_name' => $invoice->supplier_name,
            'supplier_trn' => $invoice->supplier_trn,
            'invoice_number' => $invoice->invoice_number,
            'invoice_date' => $invoice->invoice_date?->toDateString(),
            'po_reference' => $invoice->po_reference,
            'notes' => $invoice->notes_masked,
            'subtotal' => (string) $invoice->subtotal,
            'vat_total' => (string) $invoice->vat_total,
            'grand_total' => (string) $invoice->grand_total,
            'lines' => $invoice->lineItems->map(fn ($line) => [
                'description' => $line->description,
                'quantity' => (float) $line->quantity,
                'unit_price' => (float) $line->unit_price,
                'taxable' => (bool) $line->taxable,
            ])->values(),
            'zoho_status' => $invoice->zoho_status,
            'zoho_error' => $invoice->zoho_error,
            'sent_at' => $invoice->created_at?->toIso8601String(),
            'updated_at' => $invoice->updated_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    private function invoiceRules(): array
    {
        return $this->lineRules() + [
            'invoice.supplier_name' => ['required', 'string', 'max:255'],
            'invoice.supplier_trn' => ['required', 'string', 'regex:/^\d{15}$/'],
            'invoice.invoice_number' => ['required', 'string', 'max:64'],
            'invoice.invoice_date' => ['nullable', 'date'],
            'invoice.po_reference' => ['nullable', 'string', 'max:64'],
            'invoice.notes' => ['nullable', 'string', 'max:2000'],
            // Set by the BFF from the session; the plan's monthly limit is counted against it.
            'user_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ];
    }

    /** @return array<string, string> */
    private function invoiceMessages(): array
    {
        return ['invoice.supplier_trn.regex' => 'الرقم الضريبي للمورد يجب أن يتكون من 15 رقماً.'];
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

<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PurchaseInvoice extends Model
{
    public const STATUS_POSTED = 'posted';

    public const STATUS_PENDING_APPROVAL = 'pending_approval';

    public const STATUS_REJECTED = 'rejected';

    protected $fillable = [
        'reference', 'supplier_name', 'supplier_trn', 'invoice_number', 'invoice_date', 'po_reference', 'currency',
        'subtotal', 'vat_total', 'grand_total', 'threshold_aed', 'decision', 'status', 'escalation_status',
        'ledger_entries', 'notes_masked', 'decided_at', 'decision_note',
    ];

    protected function casts(): array
    {
        return [
            'invoice_date' => 'date',
            'subtotal' => 'decimal:2',
            'vat_total' => 'decimal:2',
            'grand_total' => 'decimal:2',
            'threshold_aed' => 'integer',
            'ledger_entries' => 'array',
            'decided_at' => 'datetime',
        ];
    }

    public function lineItems(): HasMany
    {
        return $this->hasMany(InvoiceLineItem::class)->orderBy('position');
    }
}

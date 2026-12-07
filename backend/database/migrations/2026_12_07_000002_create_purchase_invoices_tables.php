<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('purchase_invoices', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 32)->nullable()->unique();
            $table->string('supplier_name');
            $table->string('supplier_trn', 15);
            $table->string('invoice_number', 64);
            $table->date('invoice_date')->nullable();
            $table->string('po_reference', 64)->nullable();
            $table->char('currency', 3)->default('AED');
            $table->decimal('subtotal', 14, 2);
            $table->decimal('vat_total', 14, 2);
            $table->decimal('grand_total', 14, 2);
            $table->unsignedInteger('threshold_aed');
            $table->string('decision', 32);
            // posted | pending_approval
            $table->string('status', 32);
            // sent | not_configured | failed, or null when no escalation was needed.
            $table->string('escalation_status', 32)->nullable();
            $table->json('ledger_entries');
            $table->text('notes_masked')->nullable();
            $table->timestamps();
            // The same supplier invoice can only be posted once.
            $table->unique(['supplier_trn', 'invoice_number']);
        });

        Schema::create('invoice_line_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('purchase_invoice_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('position');
            $table->string('description', 500);
            $table->decimal('quantity', 12, 3);
            $table->decimal('unit_price', 14, 2);
            $table->boolean('taxable')->default(true);
            $table->decimal('net', 14, 2);
            $table->decimal('vat', 14, 2);
            $table->decimal('total', 14, 2);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('invoice_line_items');
        Schema::dropIfExists('purchase_invoices');
    }
};

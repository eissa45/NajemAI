<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Two organisations may hold the same supplier invoice (a bookkeeping office and its client, for
 * example). The duplicate check now looks only within the posting account's team, so the unique
 * index across every account goes; a plain index keeps that lookup fast.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('purchase_invoices', function (Blueprint $table) {
            $table->dropUnique(['supplier_trn', 'invoice_number']);
            $table->index(['user_id', 'supplier_trn', 'invoice_number'], 'purchase_invoices_account_duplicate_index');
        });
    }

    public function down(): void
    {
        Schema::table('purchase_invoices', function (Blueprint $table) {
            $table->dropIndex('purchase_invoices_account_duplicate_index');
            $table->unique(['supplier_trn', 'invoice_number']);
        });
    }
};

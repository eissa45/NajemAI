<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Additive only: records the administrator's approve/reject decision on an invoice that
 * waited for approval. Existing rows keep null in both columns.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('purchase_invoices', function (Blueprint $table) {
            $table->timestamp('decided_at')->nullable()->after('escalation_status');
            $table->string('decision_note', 500)->nullable()->after('decided_at');
            $table->index(['status', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::table('purchase_invoices', function (Blueprint $table) {
            $table->dropIndex(['status', 'created_at']);
            $table->dropColumn(['decided_at', 'decision_note']);
        });
    }
};

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Approving or rejecting a run that waits for approval, from an AI assistant or app with a personal key:
 * what each key may do (scopes), who decided each run and with which key, and an audit row per decision.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('najem_api_keys', 'scopes')) {
            Schema::table('najem_api_keys', function (Blueprint $table) {
                // null: a key made before scopes existed; it may read and run, not approve.
                $table->json('scopes')->nullable();
            });
        }
        if (! Schema::hasColumn('automation_runs', 'decided_at')) {
            Schema::table('automation_runs', function (Blueprint $table) {
                $table->timestamp('decided_at')->nullable();
                $table->unsignedBigInteger('decided_by')->nullable();
                $table->unsignedBigInteger('decided_with_key')->nullable();
                $table->string('decision_note', 500)->nullable();
                $table->string('decision_idempotency_key', 100)->nullable();
            });
        }
        if (! Schema::hasTable('najem_approval_audits')) {
            Schema::create('najem_approval_audits', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('run_id');
                $table->unsignedBigInteger('workflow_id');
                $table->unsignedBigInteger('user_id');
                $table->unsignedBigInteger('api_key_id')->nullable();
                $table->string('action', 16);
                $table->decimal('amount_aed', 14, 2)->nullable();
                $table->string('idempotency_key', 100);
                $table->string('note', 500)->nullable();
                $table->timestamp('created_at')->nullable();
                $table->index('run_id');
                $table->index('user_id');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('najem_approval_audits');
        if (Schema::hasColumn('automation_runs', 'decided_at')) {
            Schema::table('automation_runs', function (Blueprint $table) {
                $table->dropColumn(['decided_at', 'decided_by', 'decided_with_key', 'decision_note', 'decision_idempotency_key']);
            });
        }
        if (Schema::hasColumn('najem_api_keys', 'scopes')) {
            Schema::table('najem_api_keys', function (Blueprint $table) {
                $table->dropColumn('scopes');
            });
        }
    }
};

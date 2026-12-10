<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Saved workflows start to run: when each one starts (by hand, a webhook or a schedule), where
 * its result goes, and a record of every run. Adds columns and a table only; nothing is dropped.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('automation_workflows', 'trigger')) {
            Schema::table('automation_workflows', function (Blueprint $table) {
                $table->string('trigger', 16)->default('upload');
                $table->string('notify', 16)->default('whatsapp');
                $table->boolean('active')->default(false);
                $table->string('webhook_token', 64)->nullable()->unique();
                $table->timestamp('next_run_at')->nullable()->index();
                $table->timestamp('last_run_at')->nullable();
            });
        }

        if (! Schema::hasTable('automation_runs')) {
            Schema::create('automation_runs', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('workflow_id')->index();
                $table->unsignedBigInteger('user_id')->nullable()->index();
                // manual, webhook or schedule
                $table->string('source', 16);
                // completed, pending_approval or failed
                $table->string('status', 24);
                $table->string('decision', 24)->nullable();
                $table->decimal('amount_aed', 14, 2)->nullable();
                $table->string('provider', 32)->nullable();
                $table->string('model', 64)->nullable();
                // Masked before it is stored, like every other text Najem keeps.
                $table->text('input_masked')->nullable();
                $table->longText('output_masked')->nullable();
                $table->json('agents');
                $table->json('skills');
                $table->json('notified');
                $table->unsignedInteger('latency_ms')->default(0);
                $table->timestamps();
                $table->index(['workflow_id', 'created_at']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('automation_runs');
        if (Schema::hasColumn('automation_workflows', 'trigger')) {
            Schema::table('automation_workflows', function (Blueprint $table) {
                $table->dropUnique(['webhook_token']);
                $table->dropIndex(['next_run_at']);
                $table->dropColumn(['trigger', 'notify', 'active', 'webhook_token', 'next_run_at', 'last_run_at']);
            });
        }
    }
};

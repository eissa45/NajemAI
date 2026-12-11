<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Shared ground for the workspace tools: the audit of every tool call, in-app notifications,
 * and background jobs (transcription, speech, media) with idempotency, retries and cancelling.
 * workspace_id is the plan holder's user id (see App\Services\Workspace\Workspace).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('tool_calls')) {
            Schema::create('tool_calls', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('workspace_id')->index();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->string('tool', 64);
                $table->string('source', 16);
                $table->unsignedBigInteger('automation_id')->nullable();
                $table->string('cost_class', 16);
                $table->string('status', 16);
                $table->json('input')->nullable();
                $table->string('error', 190)->nullable();
                $table->unsignedInteger('duration_ms')->default(0);
                $table->timestamps();
                $table->index(['workspace_id', 'created_at']);
            });
        }

        if (! Schema::hasTable('najem_notifications')) {
            Schema::create('najem_notifications', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('workspace_id')->index();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->string('kind', 40);
                $table->string('title', 200);
                $table->text('body')->nullable();
                $table->string('link', 300)->nullable();
                $table->json('data')->nullable();
                // The same event (a reminder for one booking, a due date for one task) notifies once.
                $table->string('dedupe_key', 120)->nullable();
                $table->timestamp('read_at')->nullable();
                $table->timestamps();
                $table->unique(['user_id', 'dedupe_key']);
                $table->index(['user_id', 'read_at']);
            });
        }

        if (! Schema::hasTable('tool_jobs')) {
            Schema::create('tool_jobs', function (Blueprint $table) {
                $table->id();
                $table->uuid('uuid')->unique();
                $table->unsignedBigInteger('workspace_id')->index();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->string('kind', 32);
                $table->string('status', 16)->default('queued');
                $table->string('idempotency_key', 80);
                $table->json('input')->nullable();
                $table->json('output')->nullable();
                $table->string('error_code', 40)->nullable();
                $table->unsignedTinyInteger('attempts')->default(0);
                $table->unsignedTinyInteger('max_attempts')->default(3);
                $table->boolean('cancel_requested')->default(false);
                $table->string('subject_type', 40)->nullable();
                $table->unsignedBigInteger('subject_id')->nullable();
                $table->timestamp('available_at')->nullable();
                $table->timestamp('started_at')->nullable();
                $table->timestamp('finished_at')->nullable();
                $table->timestamps();
                // A retried request finds the job it already made.
                $table->unique(['workspace_id', 'kind', 'idempotency_key']);
                $table->index(['status', 'available_at']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('tool_jobs');
        Schema::dropIfExists('najem_notifications');
        Schema::dropIfExists('tool_calls');
    }
};

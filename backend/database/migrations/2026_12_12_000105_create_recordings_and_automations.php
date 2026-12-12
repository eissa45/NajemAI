<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Recordings (screen, microphone, uploaded) with their transcripts, the progress of background
 * jobs, and the workspace automations with a log of each run.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('recordings', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('title', 200);
            $table->string('kind', 12)->default('screen');
            $table->string('status', 12)->default('uploading');
            $table->string('path', 300)->nullable();
            $table->string('mime', 80)->nullable();
            $table->unsignedBigInteger('size')->default(0);
            $table->unsignedInteger('chunks')->default(0);
            $table->unsignedInteger('duration_seconds')->nullable();
            $table->boolean('transcribe')->default(false);
            $table->string('language', 8)->default('auto');
            $table->softDeletes();
            $table->timestamps();
            $table->index(['workspace_id', 'created_at']);
        });

        Schema::create('transcripts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('recording_id')->constrained('recordings')->cascadeOnDelete();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->string('language', 8)->nullable();
            $table->longText('text');
            $table->json('segments');
            $table->decimal('duration', 10, 2)->nullable();
            $table->string('engine', 40);
            $table->string('model', 80)->nullable();
            $table->unsignedInteger('seconds')->nullable();
            $table->timestamps();
            $table->unique('recording_id');
        });

        Schema::table('tool_jobs', function (Blueprint $table) {
            $table->decimal('progress', 4, 3)->default(0)->after('status');
        });

        Schema::create('workspace_automations', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->string('key', 40);
            $table->boolean('enabled')->default(false);
            // No paid API calls while on (the default); the owner may switch it off per automation.
            $table->boolean('zero_api')->default(true);
            $table->json('settings')->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('last_run_at')->nullable();
            $table->timestamps();
            $table->unique(['workspace_id', 'key']);
        });

        Schema::create('workspace_automation_runs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('automation_id')->constrained('workspace_automations')->cascadeOnDelete();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->string('trigger', 40);
            $table->string('dedupe_key', 120)->nullable();
            $table->string('status', 12)->default('running');
            $table->json('steps')->nullable();
            $table->json('created')->nullable();
            $table->string('error', 300)->nullable();
            $table->unsignedInteger('duration_ms')->nullable();
            $table->timestamps();
            // One run per automation and event (a retried queue job does not repeat the work).
            $table->unique(['automation_id', 'dedupe_key']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('workspace_automation_runs');
        Schema::dropIfExists('workspace_automations');
        Schema::table('tool_jobs', fn (Blueprint $table) => $table->dropColumn('progress'));
        Schema::dropIfExists('transcripts');
        Schema::dropIfExists('recordings');
    }
};

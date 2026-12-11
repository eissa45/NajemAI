<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Image and video generation requests: who asked, what, where the job is, and where its file is kept. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('media_jobs', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('kind', 10); // image | video
            $table->string('mode', 10)->default('text'); // text | image (video from a still)
            $table->text('prompt');
            $table->json('params');
            // The browser's key for one press of the button: a repeat returns the same job.
            $table->string('idempotency_key', 64);
            $table->string('input_path')->nullable();
            $table->unsignedBigInteger('source_job_id')->nullable();
            // queued (waiting in Najem) → submitted (accepted by the GPU service) → running → completed | failed
            $table->string('status', 12)->default('queued');
            $table->string('error_code', 40)->nullable();
            $table->string('output_path')->nullable();
            $table->string('output_mime', 40)->nullable();
            $table->unsignedBigInteger('output_size')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('finished_at')->nullable();
            $table->timestamps();

            $table->unique(['user_id', 'idempotency_key']);
            $table->index(['status', 'created_at']);
            $table->index(['user_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('media_jobs');
    }
};

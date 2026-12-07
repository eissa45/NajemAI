<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per Najem Bot answer, for the performance dashboard. No message text is kept:
 * only how the answer was produced and how long it took.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('chat_logs', function (Blueprint $table) {
            $table->id();
            $table->string('mode', 16);
            $table->string('depth', 8);
            $table->string('provider', 16);
            $table->string('model', 64)->nullable();
            $table->boolean('legal_context')->default(false);
            $table->boolean('masked')->default(false);
            $table->unsignedSmallInteger('attachments')->default(0);
            $table->unsignedSmallInteger('sources')->default(0);
            $table->json('agents')->nullable();
            $table->unsignedInteger('latency_ms');
            $table->timestamps();
            $table->index('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('chat_logs');
    }
};

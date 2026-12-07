<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('automation_workflows', function (Blueprint $table) {
            $table->id();
            // Only the masked prompt is stored; the clear text never reaches the database.
            $table->text('prompt_masked');
            $table->string('engine', 32);
            $table->string('engine_model', 64)->nullable();
            $table->boolean('legal_context')->default(false);
            $table->unsignedInteger('threshold_aed');
            $table->json('agents');
            $table->json('dag');
            $table->string('status', 32)->default('draft');
            $table->timestamps();
            $table->index(['engine', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('automation_workflows');
    }
};

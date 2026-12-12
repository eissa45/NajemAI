<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * The food cost target an account owner set (a percentage of sales; none means no alert) and the
 * last week alerted about, so the Monday run sends one alert a week at most.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('food_cost_settings')) {
            Schema::create('food_cost_settings', function (Blueprint $table) {
                $table->id();
                $table->foreignId('account_id')->unique()->constrained('users')->cascadeOnDelete();
                $table->decimal('target_percent', 5, 1)->nullable();
                $table->date('last_alerted_week')->nullable();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('food_cost_settings');
    }
};

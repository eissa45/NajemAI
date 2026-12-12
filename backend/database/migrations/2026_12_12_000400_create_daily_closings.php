<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * A business day's closing figures, entered by hand from the till's end-of-day (Z) report when
 * no point of sale is linked. One row per account (the plan holder) and day; amounts in fils.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('daily_closings')) {
            Schema::create('daily_closings', function (Blueprint $table) {
                $table->id();
                $table->foreignId('account_id')->constrained('users')->cascadeOnDelete();
                $table->date('business_date');
                $table->unsignedInteger('orders')->nullable();
                $table->bigInteger('net_fils');
                $table->bigInteger('vat_fils');
                $table->bigInteger('total_fils');
                $table->bigInteger('cash_fils')->nullable();
                $table->bigInteger('card_fils')->nullable();
                $table->string('note', 300)->nullable();
                $table->foreignId('entered_by')->nullable()->constrained('users')->nullOnDelete();
                $table->timestamps();
                $table->unique(['account_id', 'business_date']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('daily_closings');
    }
};

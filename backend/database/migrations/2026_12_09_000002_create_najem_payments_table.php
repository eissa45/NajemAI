<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Plan payments. One row per checkout: a month of a plan, paid through the payment provider's
 * hosted page. Amounts are in fils. No card data is stored here or anywhere in the app.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('najem_payments')) {
            return;
        }
        Schema::create('najem_payments', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('user_id')->index();
            $table->unsignedBigInteger('plan_id');
            $table->string('plan_name', 60);
            $table->unsignedInteger('amount_fils');
            $table->unsignedInteger('vat_fils');
            $table->unsignedInteger('total_fils');
            $table->string('provider', 16)->default('ziina');
            $table->string('intent_id', 64)->nullable()->unique();
            $table->string('status', 16)->default('pending');
            $table->boolean('test')->default(false);
            $table->date('paid_from')->nullable();
            $table->date('paid_until')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('najem_payments');
    }
};

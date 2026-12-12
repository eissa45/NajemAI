<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Payroll for the Wage Protection System (WPS). An employee's person number and bank account are
 * stored encrypted with APP_KEY, as the owner decided on 2026-12-12; only their last four
 * characters are kept in the clear, for the page.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payroll_settings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
            // The establishment's unique id with the Ministry (MOHRE), and its bank's routing code.
            $table->string('establishment_id', 35);
            $table->string('bank_routing_code', 9);
            $table->timestamps();
        });

        Schema::create('payroll_employees', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('name', 120);
            $table->text('person_id');            // encrypted: the MOHRE person number
            $table->string('person_id_last4', 4);
            $table->string('routing_code', 9);    // the employee's bank or exchange house
            $table->text('account');              // encrypted: IBAN or account with that agent
            $table->string('account_last4', 4);
            $table->unsignedBigInteger('basic_fils');
            $table->unsignedBigInteger('allowances_fils')->default(0);
            $table->boolean('active')->default(true);
            $table->timestamps();
            $table->index(['user_id', 'active']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payroll_employees');
        Schema::dropIfExists('payroll_settings');
    }
};

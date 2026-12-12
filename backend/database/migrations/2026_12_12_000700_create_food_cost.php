<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Food cost: the branch a purchase invoice belongs to (0 = not set), and the suppliers an account
 * leaves out of its food cost (rent, utilities, maintenance). Every other supplier counts.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('purchase_invoices', 'branch_id')) {
            Schema::table('purchase_invoices', function (Blueprint $table) {
                $table->unsignedBigInteger('branch_id')->default(0);
            });
        }
        if (! Schema::hasTable('food_cost_exclusions')) {
            Schema::create('food_cost_exclusions', function (Blueprint $table) {
                $table->id();
                $table->foreignId('account_id')->constrained('users')->cascadeOnDelete();
                $table->string('supplier_key', 191);
                $table->string('supplier_name', 255);
                $table->timestamps();
                $table->unique(['account_id', 'supplier_key']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('food_cost_exclusions');
        if (Schema::hasColumn('purchase_invoices', 'branch_id')) {
            Schema::table('purchase_invoices', function (Blueprint $table) {
                $table->dropColumn('branch_id');
            });
        }
    }
};

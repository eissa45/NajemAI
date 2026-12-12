<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Foodics: an account's link to its point of sale (the token encrypted with APP_KEY), and one row
 * per business day of closed sales, so a question about a quarter reads Najem's copy, not 90 days
 * of orders from Foodics.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('foodics_connections')) {
            Schema::create('foodics_connections', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
                $table->text('access_token');
                $table->string('business_name', 200)->nullable();
                $table->date('synced_through')->nullable();
                $table->string('sync_error', 300)->nullable();
                $table->timestamps();
            });
        }

        if (! Schema::hasTable('foodics_daily_sales')) {
            Schema::create('foodics_daily_sales', function (Blueprint $table) {
                $table->id();
                $table->foreignId('foodics_connection_id')->constrained()->cascadeOnDelete();
                $table->date('business_date');
                $table->unsignedInteger('orders');
                // Amounts in fils (1/100 AED).
                $table->bigInteger('net_fils');
                $table->bigInteger('vat_fils');
                $table->bigInteger('total_fils');
                $table->timestamp('synced_at');
                $table->unique(['foodics_connection_id', 'business_date']);
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('foodics_daily_sales');
        Schema::dropIfExists('foodics_connections');
    }
};

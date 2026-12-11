<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Zoho Books: an account's connection (its tokens encrypted with APP_KEY, the organisation and the
 * three accounts Najem's entries go to), and on each purchase invoice the journal it became there.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('zoho_books_connections')) {
            Schema::create('zoho_books_connections', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
                $table->string('accounts_server', 100);
                $table->string('api_domain', 100);
                $table->text('refresh_token');
                $table->text('access_token')->nullable();
                $table->timestamp('access_expires_at')->nullable();
                $table->string('organization_id', 40)->nullable();
                $table->string('organization_name', 200)->nullable();
                $table->string('currency_code', 8)->nullable();
                $table->string('expense_account_id', 40)->nullable();
                $table->string('vat_account_id', 40)->nullable();
                $table->string('payable_account_id', 40)->nullable();
                $table->boolean('auto_push')->default(true);
                $table->timestamps();
            });
        }

        Schema::table('purchase_invoices', function (Blueprint $table) {
            if (! Schema::hasColumn('purchase_invoices', 'zoho_status')) {
                $table->string('zoho_status', 20)->nullable();
                $table->string('zoho_journal_id', 40)->nullable();
                $table->string('zoho_error', 300)->nullable();
                $table->timestamp('zoho_pushed_at')->nullable();
            }
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('zoho_books_connections');
        if (Schema::hasColumn('purchase_invoices', 'zoho_status')) {
            Schema::table('purchase_invoices', function (Blueprint $table) {
                $table->dropColumn(['zoho_status', 'zoho_journal_id', 'zoho_error', 'zoho_pushed_at']);
            });
        }
    }
};

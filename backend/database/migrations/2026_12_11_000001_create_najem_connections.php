<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Connecting Najem to other apps: personal API keys (kept only as a SHA-256 hash; the key itself
 * is shown once), and the address each account's run results are posted to, with its signing secret.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('najem_api_keys')) {
            Schema::create('najem_api_keys', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->string('name', 80);
                $table->string('prefix', 16);
                $table->char('key_hash', 64)->unique();
                $table->timestamp('last_used_at')->nullable();
                $table->timestamp('revoked_at')->nullable();
                $table->timestamps();
                $table->index(['user_id', 'revoked_at']);
            });
        }
        if (! Schema::hasColumn('users', 'najem_webhook_url')) {
            Schema::table('users', function (Blueprint $table) {
                $table->string('najem_webhook_url', 500)->nullable();
                $table->text('najem_webhook_secret')->nullable();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('najem_api_keys');
        if (Schema::hasColumn('users', 'najem_webhook_url')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn(['najem_webhook_url', 'najem_webhook_secret']);
            });
        }
    }
};

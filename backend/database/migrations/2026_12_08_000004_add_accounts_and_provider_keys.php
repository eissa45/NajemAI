<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Accounts: a role (user or admin), an optional Google subject, and a password that may be
 * empty for Google-only accounts. Provider keys: the language-model keys an administrator
 * sets from the admin panel, stored encrypted with APP_KEY.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('role', 16)->default('user')->after('email');
            $table->string('google_sub', 64)->nullable()->unique()->after('role');
            $table->timestamp('last_login_at')->nullable();
            $table->string('password')->nullable()->change();
        });

        Schema::create('provider_keys', function (Blueprint $table) {
            $table->id();
            $table->string('provider', 32)->unique();
            $table->text('secret');
            $table->string('last4', 8);
            $table->string('updated_by')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('provider_keys');
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['google_sub']);
            $table->dropColumn(['role', 'google_sub', 'last_login_at']);
        });
    }
};

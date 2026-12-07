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
        // The staging app's users table already has a role column (default "member"); only add
        // what is missing, and leave the password column as it is (Google-only accounts get an
        // unusable random password instead of a NULL, so no table rebuild is needed).
        Schema::table('users', function (Blueprint $table) {
            if (! Schema::hasColumn('users', 'role')) {
                $table->string('role', 16)->default('user')->after('email');
            }
            if (! Schema::hasColumn('users', 'google_sub')) {
                $table->string('google_sub', 64)->nullable()->unique();
            }
            if (! Schema::hasColumn('users', 'last_login_at')) {
                $table->timestamp('last_login_at')->nullable();
            }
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
        // role may belong to the host app, so it stays.
        Schema::table('users', function (Blueprint $table) {
            $table->dropUnique(['google_sub']);
            $table->dropColumn(['google_sub', 'last_login_at']);
        });
    }
};

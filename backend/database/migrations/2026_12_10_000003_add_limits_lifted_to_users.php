<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * An administrator can lift a plan's limits for one account, for example a testing account.
 * The flag is set on the server only (forceFill), never from request input.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('users', 'najem_limits_lifted')) {
            Schema::table('users', function (Blueprint $table) {
                $table->boolean('najem_limits_lifted')->default(false);
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('users', 'najem_limits_lifted')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('najem_limits_lifted');
            });
        }
    }
};

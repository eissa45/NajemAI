<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Adding someone to a team is an invitation: the member works under the holder's plan, and
 * shares the holder's memory files, only once they accept it. Members added before this change
 * keep working as they did, so their rows count as accepted.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('najem_team_members', 'accepted_at')) {
            Schema::table('najem_team_members', function (Blueprint $table) {
                $table->timestamp('accepted_at')->nullable();
            });
            DB::table('najem_team_members')->update(['accepted_at' => now()]);
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('najem_team_members', 'accepted_at')) {
            Schema::table('najem_team_members', function (Blueprint $table) {
                $table->dropColumn('accepted_at');
            });
        }
    }
};

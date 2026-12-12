<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Payroll is the plan holder's alone. The holder may give one team member the payroll task;
 * until then the member sees no payroll and Najem Bot gives them no payroll figures.
 * Existing members start without it.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('najem_team_members', 'payroll')) {
            Schema::table('najem_team_members', function (Blueprint $table) {
                $table->boolean('payroll')->default(false);
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('najem_team_members', 'payroll')) {
            Schema::table('najem_team_members', function (Blueprint $table) {
                $table->dropColumn('payroll');
            });
        }
    }
};

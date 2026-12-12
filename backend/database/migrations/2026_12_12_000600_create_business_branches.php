<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Branches of an account (its plan holder), the team members who close each branch's day as its
 * cashiers, and the daily closing kept per branch. branch_id 0 is "no branch": an account that
 * never adds one keeps a single closing per day, as before. A removed branch is archived, so its
 * past closings stay in the totals.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('business_branches')) {
            Schema::create('business_branches', function (Blueprint $table) {
                $table->id();
                $table->foreignId('account_id')->constrained('users')->cascadeOnDelete();
                $table->string('name', 80);
                $table->timestamp('archived_at')->nullable();
                $table->timestamps();
                $table->index(['account_id', 'archived_at']);
            });
        }
        if (! Schema::hasTable('branch_cashiers')) {
            Schema::create('branch_cashiers', function (Blueprint $table) {
                $table->id();
                $table->foreignId('branch_id')->constrained('business_branches')->cascadeOnDelete();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->timestamps();
                $table->unique(['branch_id', 'user_id']);
            });
        }
        if (! Schema::hasColumn('daily_closings', 'branch_id')) {
            Schema::table('daily_closings', function (Blueprint $table) {
                $table->unsignedBigInteger('branch_id')->default(0)->after('account_id');
            });
            Schema::table('daily_closings', function (Blueprint $table) {
                $table->unique(['account_id', 'branch_id', 'business_date'], 'daily_closings_account_branch_date_unique');
            });
            Schema::table('daily_closings', function (Blueprint $table) {
                $table->dropUnique(['account_id', 'business_date']);
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('daily_closings', 'branch_id')) {
            Schema::table('daily_closings', function (Blueprint $table) {
                $table->unique(['account_id', 'business_date']);
            });
            Schema::table('daily_closings', function (Blueprint $table) {
                $table->dropUnique('daily_closings_account_branch_date_unique');
                $table->dropColumn('branch_id');
            });
        }
        Schema::dropIfExists('branch_cashiers');
        Schema::dropIfExists('business_branches');
    }
};

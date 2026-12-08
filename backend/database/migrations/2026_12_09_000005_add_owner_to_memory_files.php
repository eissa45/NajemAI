<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Memory files belong to an account: the holder of the plan the uploader works under. Files
 * with no owner are the administrators' own. The same document may be kept by two accounts,
 * so the content hash is no longer unique on its own.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('memory_files', 'user_id')) {
            Schema::table('memory_files', function (Blueprint $table) {
                $table->unsignedBigInteger('user_id')->nullable()->index();
            });
            Schema::table('memory_files', function (Blueprint $table) {
                $table->dropUnique('memory_files_sha256_unique');
                $table->index('sha256');
            });
        }
    }

    public function down(): void
    {
        // The owner column stays: dropping it would hand every account's files to everyone.
    }
};

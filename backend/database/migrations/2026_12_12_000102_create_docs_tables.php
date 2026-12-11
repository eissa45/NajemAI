<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Documents and knowledge: folders, pages (with sub-pages), versions, sharing inside the
 * workspace and read-only links, and workspace_links, which ties any record of the tools to any
 * other (a document to a project, a recording to a task, a booking to a client...).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('doc_folders', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->foreignId('parent_id')->nullable()->constrained('doc_folders')->nullOnDelete();
            $table->string('name', 120);
            $table->foreignId('created_by')->constrained('users')->cascadeOnDelete();
            $table->timestamps();
        });

        Schema::create('docs', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->foreignId('folder_id')->nullable()->constrained('doc_folders')->nullOnDelete();
            $table->foreignId('parent_id')->nullable()->constrained('docs')->nullOnDelete();
            $table->string('title', 200);
            $table->json('content');
            $table->longText('text');
            // Normalised Arabic/Latin text for search (no diacritics, unified alef/yaa/taa marbuta).
            $table->longText('search_text');
            $table->json('tags')->nullable();
            $table->string('visibility', 12)->default('workspace');
            $table->string('source', 16)->default('manual');
            $table->unsignedInteger('version')->default(1);
            $table->foreignId('created_by')->constrained('users')->cascadeOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->softDeletes();
            $table->timestamps();
            $table->index(['workspace_id', 'updated_at']);
        });
        if (DB::connection()->getDriverName() === 'mysql') {
            DB::statement('ALTER TABLE docs ADD FULLTEXT docs_search_fulltext (title, search_text)');
        }

        Schema::create('doc_versions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('doc_id')->constrained('docs')->cascadeOnDelete();
            $table->unsignedInteger('version');
            $table->string('title', 200);
            $table->json('content');
            $table->string('reason', 16)->default('autosave');
            $table->foreignId('created_by')->constrained('users')->cascadeOnDelete();
            $table->timestamp('created_at')->nullable();
            $table->index(['doc_id', 'id']);
        });

        Schema::create('doc_shares', function (Blueprint $table) {
            $table->id();
            $table->foreignId('doc_id')->constrained('docs')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('permission', 8);
            $table->timestamps();
            $table->unique(['doc_id', 'user_id']);
        });

        Schema::create('share_links', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->string('subject_type', 24);
            $table->unsignedBigInteger('subject_id');
            // Only the sha256 of the link's secret is stored.
            $table->string('token_hash', 64)->unique();
            $table->timestamp('expires_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->unsignedInteger('views')->default(0);
            $table->foreignId('created_by')->constrained('users')->cascadeOnDelete();
            $table->timestamps();
            $table->index(['subject_type', 'subject_id']);
        });

        Schema::create('workspace_links', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->string('from_type', 24);
            $table->unsignedBigInteger('from_id');
            $table->string('to_type', 24);
            $table->unsignedBigInteger('to_id');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['from_type', 'from_id', 'to_type', 'to_id'], 'workspace_links_pair');
            $table->index(['to_type', 'to_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('workspace_links');
        Schema::dropIfExists('share_links');
        Schema::dropIfExists('doc_shares');
        Schema::dropIfExists('doc_versions');
        Schema::dropIfExists('docs');
        Schema::dropIfExists('doc_folders');
    }
};

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * The organisation's own settings: contact details, links to its shared folders and drives,
 * and the "memory" files the agents may read. One organisation per installation.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('organization_settings', function (Blueprint $table) {
            $table->id();
            $table->string('organization_name')->nullable();
            $table->string('contact_name')->nullable();
            $table->string('phone', 32)->nullable();
            $table->string('whatsapp', 32)->nullable();
            $table->string('email')->nullable();
            $table->string('emirate', 32)->nullable();
            $table->string('trade_license', 64)->nullable();
            $table->string('trn', 15)->nullable();
            // [{kind, label, url}]: Google Drive, OneDrive, SharePoint, Dropbox or a shared folder.
            $table->json('links')->nullable();
            $table->timestamps();
        });

        Schema::create('memory_files', function (Blueprint $table) {
            $table->id();
            $table->string('original_name');
            $table->string('stored_path');
            $table->string('extension', 8);
            $table->unsignedBigInteger('size');
            $table->char('sha256', 64)->unique();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('memory_files');
        Schema::dropIfExists('organization_settings');
    }
};

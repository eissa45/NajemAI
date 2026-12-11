<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Bookings: meeting types with weekly hours, and the bookings made on them. A host can never be
 * booked twice for one start time: confirmed bookings carry slot_key ("host:start"), unique; a
 * cancelled one clears it. Overlaps of different lengths are refused inside a locked transaction.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('booking_types', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->foreignId('host_id')->constrained('users')->cascadeOnDelete();
            $table->string('slug', 80)->unique();
            $table->string('title', 160);
            $table->text('description')->nullable();
            $table->unsignedSmallInteger('duration_minutes')->default(30);
            $table->unsignedSmallInteger('buffer_before')->default(0);
            $table->unsignedSmallInteger('buffer_after')->default(0);
            $table->unsignedInteger('min_notice_minutes')->default(120);
            $table->unsignedSmallInteger('max_days_ahead')->default(60);
            $table->unsignedSmallInteger('max_per_day')->nullable();
            $table->string('timezone', 64)->default('Asia/Dubai');
            $table->json('weekly');
            $table->json('overrides')->nullable();
            $table->string('location_type', 16)->default('online');
            $table->string('location', 300)->nullable();
            $table->json('questions')->nullable();
            $table->boolean('email_guest')->default(false);
            $table->boolean('active')->default(true);
            $table->foreignId('created_by')->constrained('users')->cascadeOnDelete();
            $table->timestamps();
        });

        Schema::create('bookings', function (Blueprint $table) {
            $table->id();
            $table->uuid('uuid')->unique();
            $table->unsignedBigInteger('workspace_id')->index();
            $table->foreignId('booking_type_id')->constrained('booking_types')->cascadeOnDelete();
            $table->foreignId('host_id')->constrained('users')->cascadeOnDelete();
            $table->dateTime('starts_at');
            $table->dateTime('ends_at');
            $table->string('slot_key', 80)->nullable()->unique();
            $table->string('status', 12)->default('confirmed');
            $table->string('guest_name', 120);
            $table->string('guest_email', 190)->nullable();
            $table->string('guest_phone', 40)->nullable();
            $table->string('guest_timezone', 64)->nullable();
            $table->text('notes')->nullable();
            $table->json('answers')->nullable();
            $table->string('manage_token_hash', 64)->nullable()->unique();
            $table->dateTime('previous_starts_at')->nullable();
            $table->unsignedSmallInteger('reschedules')->default(0);
            $table->string('cancel_reason', 300)->nullable();
            $table->dateTime('cancelled_at')->nullable();
            $table->string('source', 12)->default('public');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['host_id', 'status', 'starts_at']);
            $table->index(['workspace_id', 'starts_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('bookings');
        Schema::dropIfExists('booking_types');
    }
};

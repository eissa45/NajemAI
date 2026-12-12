<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * The morning reminder a person chose when yesterday has no daily closing: on or off, and the
 * last day reminded about, so a repeated run sends nothing twice.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('closing_reminders')) {
            Schema::create('closing_reminders', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->unique()->constrained()->cascadeOnDelete();
                $table->boolean('enabled')->default(false);
                $table->date('last_reminded_for')->nullable();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('closing_reminders');
    }
};

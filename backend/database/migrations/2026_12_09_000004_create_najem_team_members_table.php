<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * The users a plan covers besides its holder: the holder's account id and each member's email
 * (lower case). A member is matched to an account by that email, so one can be added before
 * signing up. An email belongs to one team at most.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('najem_team_members')) {
            Schema::create('najem_team_members', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('owner_id')->index();
                $table->string('email', 190)->unique();
                $table->timestamps();
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('najem_team_members');
    }
};

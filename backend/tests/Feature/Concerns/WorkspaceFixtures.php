<?php

namespace Tests\Feature\Concerns;

use App\Models\NajemPlan;
use App\Models\User;

/** A business-plan holder with an accepted team member, and an unrelated account. */
trait WorkspaceFixtures
{
    protected function headers(): array
    {
        return ['Authorization' => 'Bearer test-token'];
    }

    protected function holder(): User
    {
        $user = User::factory()->create();
        $user->forceFill([
            'najem_plan_id' => NajemPlan::query()->where('slug', 'business')->value('id'),
            'najem_plan_until' => now()->addMonth()->toDateString(),
        ])->save();

        return $user;
    }

    /** @return array{0: User, 1: User} holder and accepted member */
    protected function team(): array
    {
        $holder = $this->holder();
        $member = User::factory()->create();
        $this->postJson('/api/v1/account/team', ['user_id' => $holder->id, 'email' => $member->email], $this->headers())->assertCreated();
        $this->postJson('/api/v1/account/team/membership', ['user_id' => $member->id], $this->headers())->assertOk();

        return [$holder, $member];
    }
}

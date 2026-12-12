<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\Payroll\PayrollAccess;
use App\Services\Tools\NajemTools;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Feature\Concerns\WorkspaceFixtures;
use Tests\TestCase;

/**
 * «المستخدم الوحيد هو من يرى خدمة الرواتب إلا إذا اضاف موظف يخوله بالمهمة»: payroll is the
 * plan holder's alone, unless the holder gives a team member the payroll task.
 */
class PayrollAccessTest extends TestCase
{
    use RefreshDatabase;
    use WorkspaceFixtures;

    /** The holder's payroll: employer details and one employee. */
    private function payroll(User $holder): int
    {
        $this->putJson('/api/v1/account/payroll/settings', ['user_id' => $holder->id, 'establishment_id' => '123456', 'bank_routing_code' => '802420101'], $this->headers())->assertOk();
        $response = $this->postJson('/api/v1/account/payroll/employees', [
            'user_id' => $holder->id, 'name' => 'سارة باريستا', 'person_id' => '10012345678901', 'routing_code' => '803320101',
            'account' => 'AE070331234567890123456', 'basic' => 4000, 'allowances' => 1000,
        ], $this->headers())->assertCreated();

        return (int) $response->json('employees.0.id');
    }

    private function memberRow(User $holder, User $member): int
    {
        return (int) DB::table('najem_team_members')->where('owner_id', $holder->id)->where('email', Str::lower($member->email))->value('id');
    }

    private function grant(User $holder, User $member, bool $payroll): void
    {
        $this->putJson('/api/v1/account/team/'.$this->memberRow($holder, $member), ['user_id' => $holder->id, 'payroll' => $payroll], $this->headers())
            ->assertOk()->assertJsonPath('members.0.payroll', $payroll);
    }

    /** Every payroll route, the WPS file included, as [method, path, body]. */
    private function routes(int $employee): array
    {
        return [
            ['GET', '/api/v1/account/payroll', []],
            ['PUT', '/api/v1/account/payroll/settings', ['establishment_id' => '999999', 'bank_routing_code' => '802420101']],
            ['POST', '/api/v1/account/payroll/employees', ['name' => 'دخيل', 'person_id' => '10099999999901', 'routing_code' => '803320101', 'account' => '0123456789', 'basic' => 1]],
            ['PUT', "/api/v1/account/payroll/employees/$employee", ['basic' => 1]],
            ['DELETE', "/api/v1/account/payroll/employees/$employee", []],
            ['POST', '/api/v1/account/payroll/run', ['month' => '2026-11', 'lines' => []]],
        ];
    }

    private function toolNames(User $user): array
    {
        return array_column(NajemTools::for($user->id)->definitions(), 'name');
    }

    public function test_the_owner_sees_payroll_and_its_summary(): void
    {
        [$holder] = $this->team();
        $this->payroll($holder);

        $this->getJson('/api/v1/account/payroll/access?user_id='.$holder->id, $this->headers())
            ->assertOk()->assertExactJson(['allowed' => true, 'holder' => true]);
        $this->getJson('/api/v1/account/payroll?user_id='.$holder->id, $this->headers())
            ->assertOk()->assertJsonPath('employees.0.name', 'سارة باريستا');
        $this->postJson('/api/v1/account/payroll/run', ['user_id' => $holder->id, 'month' => '2026-11', 'lines' => []], $this->headers())->assertOk();

        $this->assertContains('my_payroll_summary', $this->toolNames($holder));
        $this->assertSame(1, NajemTools::for($holder->id)->call('my_payroll_summary', [])['active_employees']);
    }

    public function test_a_member_without_the_task_is_refused_everywhere(): void
    {
        [$holder, $member] = $this->team();
        $employee = $this->payroll($holder);

        $this->getJson('/api/v1/account/payroll/access?user_id='.$member->id, $this->headers())
            ->assertOk()->assertExactJson(['allowed' => false, 'holder' => false]);

        foreach ($this->routes($employee) as [$method, $path, $body]) {
            $response = $this->json($method, $path, $body + ['user_id' => $member->id], $this->headers());
            $response->assertForbidden()->assertJsonPath('message', PayrollAccess::REFUSAL);
            $this->assertStringNotContainsString('سارة', $response->getContent(), "$method $path");
        }

        // Nothing of the holder's payroll changed.
        $this->assertDatabaseHas('payroll_settings', ['user_id' => $holder->id, 'establishment_id' => '0000000123456']);
        $this->assertDatabaseHas('payroll_employees', ['id' => $employee, 'user_id' => $holder->id, 'basic_fils' => 400000]);
        $this->assertSame(1, DB::table('payroll_employees')->count());

        // Najem Bot neither offers nor runs the payroll summary for them.
        $this->assertNotContains('my_payroll_summary', $this->toolNames($member));
        $this->assertSame(['error' => 'unknown tool'], NajemTools::for($member->id)->call('my_payroll_summary', []));
    }

    public function test_a_member_with_the_task_works_on_the_holders_payroll(): void
    {
        [$holder, $member] = $this->team();
        $employee = $this->payroll($holder);
        $this->grant($holder, $member, true);

        $this->getJson('/api/v1/account/payroll/access?user_id='.$member->id, $this->headers())
            ->assertOk()->assertExactJson(['allowed' => true, 'holder' => false]);
        $this->getJson('/api/v1/account/payroll?user_id='.$member->id, $this->headers())
            ->assertOk()->assertJsonPath('employees.0.name', 'سارة باريستا')->assertJsonPath('settings.establishment_id', '0000000123456');
        $this->putJson("/api/v1/account/payroll/employees/$employee", ['user_id' => $member->id, 'basic' => 4500], $this->headers())
            ->assertOk()->assertJsonPath('employees.0.basic', '4500.00');
        $this->postJson('/api/v1/account/payroll/run', ['user_id' => $member->id, 'month' => '2026-11', 'lines' => []], $this->headers())->assertOk();

        // Everything stays on the holder's payroll; the member keeps none of their own.
        $this->assertSame(0, DB::table('payroll_employees')->where('user_id', $member->id)->count());
        $this->assertContains('my_payroll_summary', $this->toolNames($member));
        $this->assertSame('5500.00', NajemTools::for($member->id)->call('my_payroll_summary', [])['monthly_fixed_total_aed']);
    }

    public function test_taking_the_task_back_refuses_the_member_again(): void
    {
        [$holder, $member] = $this->team();
        $this->payroll($holder);
        $this->grant($holder, $member, true);
        $this->getJson('/api/v1/account/payroll?user_id='.$member->id, $this->headers())->assertOk();

        $this->grant($holder, $member, false);

        $this->getJson('/api/v1/account/payroll?user_id='.$member->id, $this->headers())->assertForbidden();
        $this->assertNotContains('my_payroll_summary', $this->toolNames($member));

        // Removing the member and adding them again does not bring the task back.
        $this->grant($holder, $member, true);
        $this->deleteJson('/api/v1/account/team/'.$this->memberRow($holder, $member).'?user_id='.$holder->id, [], $this->headers())->assertOk();
        $this->postJson('/api/v1/account/team', ['user_id' => $holder->id, 'email' => $member->email], $this->headers())->assertCreated();
        $this->postJson('/api/v1/account/team/membership', ['user_id' => $member->id], $this->headers())->assertOk();
        $this->getJson('/api/v1/account/payroll?user_id='.$member->id, $this->headers())->assertForbidden();
    }

    public function test_only_the_holder_can_give_the_task(): void
    {
        [$holder, $member] = $this->team();
        $row = $this->memberRow($holder, $member);

        // The member cannot give it to themself: the row is not in their own team.
        $this->putJson("/api/v1/account/team/$row", ['user_id' => $member->id, 'payroll' => true], $this->headers())->assertNotFound();
        $this->assertFalse((bool) DB::table('najem_team_members')->where('id', $row)->value('payroll'));

        // An unrelated account is not in the team either.
        $stranger = $this->holder();
        $this->putJson("/api/v1/account/team/$row", ['user_id' => $stranger->id, 'payroll' => true], $this->headers())->assertNotFound();
        $this->getJson('/api/v1/account/team?user_id='.$holder->id, $this->headers())->assertOk()->assertJsonPath('members.0.payroll', false);
    }

    public function test_an_account_on_its_own_keeps_its_own_payroll(): void
    {
        $solo = User::factory()->create();
        $this->getJson('/api/v1/account/payroll/access?user_id='.$solo->id, $this->headers())
            ->assertOk()->assertExactJson(['allowed' => true, 'holder' => true]);
        $this->getJson('/api/v1/account/payroll?user_id='.$solo->id, $this->headers())->assertOk();
    }
}

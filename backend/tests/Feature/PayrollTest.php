<?php

namespace Tests\Feature;

use App\Models\PayrollEmployee;
use App\Models\User;
use App\Services\Tools\NajemTools;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PayrollTest extends TestCase
{
    use RefreshDatabase;

    private const IBAN = 'AE070331234567890123456';

    private function employer(User $user): void
    {
        $this->putJson('/api/v1/account/payroll/settings', ['user_id' => $user->id, 'establishment_id' => '123456', 'bank_routing_code' => '802420101'])
            ->assertOk()->assertJsonPath('settings.establishment_id', '0000000123456');
    }

    private function hire(User $user, array $overrides = []): int
    {
        $response = $this->postJson('/api/v1/account/payroll/employees', $overrides + [
            'user_id' => $user->id, 'name' => 'سارة باريستا', 'person_id' => '10012345678901', 'routing_code' => '803320101',
            'account' => 'AE07 0331 2345 6789 0123 456', 'basic' => 4000, 'allowances' => 1000,
        ])->assertCreated();

        return (int) collect($response->json('employees'))->firstWhere('name', $overrides['name'] ?? 'سارة باريستا')['id'];
    }

    public function test_ids_and_accounts_are_stored_encrypted_and_shown_masked(): void
    {
        $user = User::factory()->create();
        $this->employer($user);
        $this->hire($user);

        $state = $this->getJson('/api/v1/account/payroll?user_id='.$user->id)->assertOk();
        $body = $state->getContent();
        $this->assertStringNotContainsString(self::IBAN, $body);
        $this->assertStringNotContainsString('10012345678901', $body);
        $state->assertJsonPath('employees.0.account', '••••3456')->assertJsonPath('employees.0.person_id', '••••8901')
            ->assertJsonPath('employees.0.basic', '4000.00');

        // In the database only the encrypted form and the last four characters.
        $row = (array) DB::table('payroll_employees')->first();
        $this->assertStringNotContainsString(self::IBAN, $row['account']);
        $this->assertStringNotContainsString('10012345678901', $row['person_id']);
        $this->assertSame(self::IBAN, PayrollEmployee::query()->first()->account);
    }

    public function test_the_month_file_follows_the_wps_format(): void
    {
        $user = User::factory()->create();
        $this->employer($user);
        $sara = $this->hire($user);
        $omar = $this->hire($user, ['name' => 'عمر', 'person_id' => '20098765432101', 'account' => '0123456789', 'basic' => 3100, 'allowances' => 0]);
        $this->hire($user, ['name' => 'موظف سابق', 'person_id' => '30011112222333', 'active' => false]);

        $out = $this->postJson('/api/v1/account/payroll/run', ['user_id' => $user->id, 'month' => '2026-11', 'reference' => 'Laloca, Nov',
            'lines' => [['employee_id' => $sara, 'variable' => 250.5], ['employee_id' => $omar, 'unpaid_days' => 3]]])->assertOk();

        $lines = explode("\r\n", rtrim($out->json('content'), "\r\n"));
        $this->assertCount(3, $lines); // two active employees, then the control record
        // Sara: 5,000 fixed, 250.50 variable, 30 days in November.
        $this->assertSame('EDR,10012345678901,803320101,'.self::IBAN.',2026-11-01,2026-11-30,30,5000.00,250.50,0', $lines[0]);
        // Omar: 3 unpaid days take 3/30 of 3,100 = 310.00.
        $this->assertSame('EDR,20098765432101,803320101,0123456789,2026-11-01,2026-11-30,30,2790.00,0.00,3', $lines[1]);
        $scr = explode(',', $lines[2]);
        $this->assertSame(['SCR', '0000000123456', '802420101'], array_slice($scr, 0, 3));
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}$/', $scr[3]);
        $this->assertMatchesRegularExpression('/^\d{4}$/', $scr[4]);
        $this->assertSame(['112026', '2', '8040.50', 'AED', 'Laloca Nov'], array_slice($scr, 5));
        $this->assertMatchesRegularExpression('/^0000000123456\d{12}\.SIF$/', $out->json('filename'));

        // The summary the page shows is masked.
        $out->assertJsonPath('summary.total', '8040.50')->assertJsonPath('summary.lines.1.deduction', '310.00');
        $this->assertStringNotContainsString(self::IBAN, json_encode($out->json('summary')));
    }

    public function test_bad_details_are_refused_in_arabic(): void
    {
        $user = User::factory()->create();
        $base = ['user_id' => $user->id, 'name' => 'س', 'person_id' => '10012345678901', 'routing_code' => '803320101', 'account' => self::IBAN, 'basic' => 3000];
        $this->postJson('/api/v1/account/payroll/employees', ['person_id' => '1234'] + $base)->assertStatus(422)->assertJsonPath('errors.payroll.0', fn ($m) => str_contains($m, '14'));
        $this->postJson('/api/v1/account/payroll/employees', ['routing_code' => '12345'] + $base)->assertStatus(422);
        $this->postJson('/api/v1/account/payroll/employees', ['account' => 'AE0703312345'] + $base)->assertStatus(422);
        $this->putJson('/api/v1/account/payroll/settings', ['user_id' => $user->id, 'establishment_id' => '12-AB', 'bank_routing_code' => '802420101'])->assertStatus(422);

        // No employer details yet: the file can't be made.
        $this->postJson('/api/v1/account/payroll/employees', $base)->assertCreated();
        $this->postJson('/api/v1/account/payroll/run', ['user_id' => $user->id, 'month' => '2026-11'])->assertStatus(422);
        $this->employer($user);
        $id = PayrollEmployee::query()->value('id');
        $this->postJson('/api/v1/account/payroll/run', ['user_id' => $user->id, 'month' => '2026-02', 'lines' => [['employee_id' => $id, 'unpaid_days' => 29]]])
            ->assertStatus(422); // February 2026 has 28 days
    }

    public function test_an_account_sees_and_changes_only_its_own_employees(): void
    {
        $owner = User::factory()->create();
        $stranger = User::factory()->create();
        $id = $this->hire($owner);

        $this->putJson("/api/v1/account/payroll/employees/$id", ['user_id' => $stranger->id, 'basic' => 1])->assertNotFound();
        $this->deleteJson("/api/v1/account/payroll/employees/$id?user_id=".$stranger->id)->assertNotFound();
        $this->getJson('/api/v1/account/payroll?user_id='.$stranger->id)->assertOk()->assertJsonCount(0, 'employees');

        // Editing keeps the stored account when none is sent.
        $this->putJson("/api/v1/account/payroll/employees/$id", ['user_id' => $owner->id, 'basic' => 4500])->assertOk()
            ->assertJsonPath('employees.0.basic', '4500.00')->assertJsonPath('employees.0.account', '••••3456');
        $this->deleteJson("/api/v1/account/payroll/employees/$id?user_id=".$owner->id)->assertOk()->assertJsonCount(0, 'employees');
    }

    public function test_najem_bot_sees_totals_but_never_accounts_or_ids(): void
    {
        $owner = User::factory()->create();
        $this->assertNotContains('my_payroll_summary', array_column(NajemTools::for($owner->id)->definitions(), 'name'));
        $this->hire($owner);
        $this->hire($owner, ['name' => 'عمر', 'person_id' => '20098765432101', 'basic' => 3100, 'allowances' => 0]);

        $tools = NajemTools::for($owner->id);
        $this->assertContains('my_payroll_summary', array_column($tools->definitions(), 'name'));
        $out = $tools->call('my_payroll_summary', []);
        $this->assertSame(2, $out['active_employees']);
        $this->assertSame('8100.00', $out['monthly_fixed_total_aed']);
        $text = json_encode($out, JSON_UNESCAPED_UNICODE);
        $this->assertStringNotContainsString('3456', $text);
        $this->assertStringNotContainsString('10012345678901', $text);
        $this->assertStringNotContainsString('عمر', $text);
        $this->assertStringNotContainsString('3100', $text);
        $this->assertArrayNotHasKey('employees', $out);
        $this->assertSame(['error' => 'unknown tool'], NajemTools::for(null)->call('my_payroll_summary', []));
    }
}

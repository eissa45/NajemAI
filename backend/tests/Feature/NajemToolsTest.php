<?php

namespace Tests\Feature;

use App\Models\PurchaseInvoice;
use App\Models\User;
use App\Services\Tools\NajemTools;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class NajemToolsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'najem_llm.order' => ['anthropic', 'openai', 'gemini', 'openrouter'],
            'najem_llm.providers.anthropic.key' => null,
            'najem_llm.providers.openai.key' => null,
            'najem_llm.providers.gemini.key' => null,
            'najem_llm.providers.openrouter.key' => null,
        ]);
    }

    private function tools(?int $user = null): NajemTools
    {
        return NajemTools::for($user)->asOf('2026-12-11');
    }

    public function test_vat_is_exact_in_both_directions(): void
    {
        $this->assertSame(['rate_percent' => 5, 'net_aed' => '1000.00', 'vat_aed' => '50.00', 'total_aed' => '1050.00'],
            $this->tools()->call('uae_vat', ['amount' => 1000, 'includes_vat' => false]));
        $this->assertSame(['rate_percent' => 5, 'net_aed' => '100.00', 'vat_aed' => '5.00', 'total_aed' => '105.00'],
            $this->tools()->call('uae_vat', ['amount' => '105', 'includes_vat' => true]));
        $this->assertSame('0.00', $this->tools()->call('uae_vat', ['amount' => 200, 'includes_vat' => false, 'zero_rated' => true])['vat_aed']);
        // Arabic digits and thousands separators are read too.
        $this->assertSame('61.73', $this->tools()->call('uae_vat', ['amount' => '١٬٢٣٤٫٥٠', 'includes_vat' => false])['vat_aed']);
    }

    public function test_gratuity_follows_the_21_and_30_day_rule_and_the_cap(): void
    {
        $tools = $this->tools();
        // Three years at 9,000 basic: 63 days of 300 = 18,900.
        $this->assertSame('18900.00', $tools->call('uae_gratuity', ['basic_monthly_salary' => 9000, 'years_of_service' => 3])['gratuity_aed']);
        // Seven years: 5×21 + 2×30 = 165 days of 300 = 49,500.
        $this->assertSame('49500.00', $tools->call('uae_gratuity', ['basic_monthly_salary' => 9000, 'years_of_service' => 7])['gratuity_aed']);
        // Thirty years would be 795 days, capped at 24 months.
        $capped = $tools->call('uae_gratuity', ['basic_monthly_salary' => 10000, 'years_of_service' => 30]);
        $this->assertSame('240000.00', $capped['gratuity_aed']);
        $this->assertTrue($capped['capped_at_two_years_wage']);
        // Under a year: nothing.
        $this->assertSame('0.00', $tools->call('uae_gratuity', ['basic_monthly_salary' => 9000, 'start_date' => '2026-03-01'])['gratuity_aed']);
        $this->assertArrayHasKey('error', $tools->call('uae_gratuity', ['basic_monthly_salary' => 9000]));
    }

    public function test_blank_optional_inputs_count_as_not_given(): void
    {
        // What OpenAI sends for "7 years, basic 9000": the optional dates as empty strings.
        $result = $this->tools()->call('uae_gratuity', [
            'basic_monthly_salary' => 9000, 'start_date' => '', 'end_date' => '', 'years_of_service' => 7, 'unpaid_leave_days' => 0,
        ]);
        $this->assertArrayNotHasKey('error', $result);
        $this->assertSame('49500.00', $result['gratuity_aed']);
        $this->assertSame($result, $this->tools()->call('uae_gratuity', ['basic_monthly_salary' => 9000, 'years_of_service' => 7]));

        $this->assertArrayNotHasKey('error', $this->tools()->call('uae_corporate_tax', ['taxable_income' => 500000, 'period_end' => ' ', 'revenue' => null]));
        // A required date left blank is still refused.
        $this->assertSame('start_date must be YYYY-MM-DD', $this->tools()->call('date_add_days', ['start_date' => '', 'days' => 3])['error']);
    }

    public function test_a_tax_period_the_person_never_stated_is_not_used(): void
    {
        $asked = fn (string $question) => $this->tools()->heard($question);

        // The model made up a period: it is dropped, and the result says none was stated.
        $plain = $asked('شركة أرباحها الخاضعة للضريبة 1,200,000 درهم، كم ضريبة الشركات عليها؟')
            ->call('uae_corporate_tax', ['taxable_income' => 1200000, 'revenue' => 0, 'small_business_relief' => false, 'period_end' => '2025-12-31']);
        $this->assertSame('74250.00', $plain['tax_aed']);
        $this->assertSame('not stated', $plain['period_end']);
        $this->assertArrayHasKey('period_end_ignored', $plain);

        // A made-up later period must not take the relief away, and the condition is spelt out.
        $relief = $asked('إيراداتنا 2,500,000 وأرباحنا 900,000، هل نستفيد من إعفاء الأعمال الصغيرة؟')
            ->call('uae_corporate_tax', ['taxable_income' => 900000, 'revenue' => 2500000, 'small_business_relief' => true, 'period_end' => '2027-12-31']);
        $this->assertTrue($relief['small_business_relief']);
        $this->assertSame('not stated', $relief['period_end']);
        $this->assertStringContainsString('31 December 2026', $relief['note']);

        // A period the person wrote is used, in Western or Arabic-Indic digits.
        foreach (['الفترة تنتهي 31 ديسمبر 2027', 'الفترة تنتهي ٣١ ديسمبر ٢٠٢٧'] as $question) {
            $late = $asked($question)->call('uae_corporate_tax', ['taxable_income' => 900000, 'revenue' => 2500000, 'small_business_relief' => true, 'period_end' => '2027-12-31']);
            $this->assertFalse($late['small_business_relief']);
            $this->assertSame('2027-12-31', $late['period_end']);
        }

        // Relief cannot rest on a made-up zero revenue.
        $this->assertArrayHasKey('error', $this->tools()->call('uae_corporate_tax', ['taxable_income' => 900000, 'revenue' => 0, 'small_business_relief' => true]));
    }

    public function test_corporate_tax_threshold_and_small_business_relief(): void
    {
        $tools = $this->tools();
        $this->assertSame('11250.00', $tools->call('uae_corporate_tax', ['taxable_income' => 500000])['tax_aed']);
        $this->assertSame('0.00', $tools->call('uae_corporate_tax', ['taxable_income' => 300000])['tax_aed']);
        $relief = $tools->call('uae_corporate_tax', ['taxable_income' => 900000, 'revenue' => 2500000, 'small_business_relief' => true, 'period_end' => '2026-12-31']);
        $this->assertTrue($relief['small_business_relief']);
        $late = $tools->call('uae_corporate_tax', ['taxable_income' => 900000, 'revenue' => 2500000, 'small_business_relief' => true, 'period_end' => '2027-12-31']);
        $this->assertSame('47250.00', $late['tax_aed']);
    }

    public function test_rent_transfer_trn_and_dates(): void
    {
        $tools = $this->tools();
        $rent = $tools->call('dubai_rent_increase', ['current_annual_rent' => 80000, 'average_market_rent' => 100000]);
        $this->assertSame(5, $rent['max_increase_percent']);
        $this->assertSame('84000.00', $rent['max_new_annual_rent_aed']);
        $this->assertSame('4000.00', $rent['max_increase_aed']);
        $wide = $tools->call('dubai_rent_increase', ['current_annual_rent' => 65000, 'average_market_rent' => 100000]);
        $this->assertSame(['9750.00', '74750.00'], [$wide['max_increase_aed'], $wide['max_new_annual_rent_aed']]);
        $this->assertSame('0.00', $tools->call('dubai_rent_increase', ['current_annual_rent' => 95000, 'average_market_rent' => 100000])['max_increase_aed']);
        $this->assertSame(0,$tools->call('dubai_rent_increase', ['current_annual_rent' => 95000, 'average_market_rent' => 100000])['max_increase_percent']);
        $this->assertSame(20, $tools->call('dubai_rent_increase', ['current_annual_rent' => 50000, 'average_market_rent' => 100000])['max_increase_percent']);

        $this->assertSame('80000.00', $tools->call('dubai_transfer_fee', ['sale_price' => 2000000])['transfer_fee_aed']);

        $this->assertTrue($tools->call('trn_format_check', ['trn' => '100-1234-5678-901'])['format_valid'] === false);
        $this->assertTrue($tools->call('trn_format_check', ['trn' => '100 123 456 789 012'])['format_valid']);

        $date = $tools->call('date_add_days', ['start_date' => '2026-12-11', 'days' => 30]);
        $this->assertSame('2027-01-10', $date['date']);
        $this->assertTrue($date['falls_on_weekend']);

        $this->assertArrayHasKey('error', $tools->call('dubai_transfer_fee', ['sale_price' => 'كثير']));
        $this->assertSame(['error' => 'unknown tool'], $tools->call('rm_rf', []));
        $this->assertCount(10, $tools->calls());
    }

    public function test_a_zero_or_missing_amount_is_refused_not_priced(): void
    {
        $tools = $this->tools();
        // What OpenAI sent for «كم رسوم نقل ملكية عقار في دبي؟», which names no price.
        $this->assertStringContainsString('ask the person', $tools->call('dubai_transfer_fee', ['sale_price' => 0])['error']);
        $this->assertStringContainsString('ask the person', $tools->call('dubai_transfer_fee', [])['error']);
        $this->assertArrayHasKey('error', $tools->call('uae_vat', ['amount' => 0, 'includes_vat' => false]));
        $this->assertArrayHasKey('error', $tools->call('uae_gratuity', ['basic_monthly_salary' => '0', 'years_of_service' => 7]));
        $this->assertArrayHasKey('error', $tools->call('dubai_rent_increase', ['current_annual_rent' => 0, 'average_market_rent' => 100000]));
        $this->assertArrayHasKey('error', $tools->call('dubai_rent_increase', ['current_annual_rent' => 80000, 'average_market_rent' => 0]));
        // Zero is still a real answer where it can be: no taxable income means no tax.
        $this->assertSame('0.00', $tools->call('uae_corporate_tax', ['taxable_income' => 0])['tax_aed']);
    }

    public function test_invoice_totals_are_only_for_the_signed_in_account(): void
    {
        $mine = User::factory()->create();
        $other = User::factory()->create();
        $make = fn (User $user, string $status, float $sub) => PurchaseInvoice::query()->forceCreate([
            'user_id' => $user->id, 'reference' => 'NJM-'.uniqid(), 'invoice_number' => uniqid(), 'supplier_name' => 'مورد',
            'supplier_trn' => '100123456789012', 'invoice_date' => '2026-12-01', 'currency' => 'AED',
            'subtotal' => $sub, 'vat_total' => round($sub * 0.05, 2), 'grand_total' => round($sub * 1.05, 2),
            'status' => $status, 'threshold_aed' => 10000, 'decision' => 'auto', 'ledger_entries' => [],
        ]);
        $make($mine, 'posted', 1000);
        $make($mine, 'posted', 2000);
        $make($other, 'posted', 9999);

        $this->assertNotContains('my_purchase_invoices', array_column($this->tools()->definitions(), 'name'));
        $this->assertSame(['error' => 'unknown tool'], $this->tools()->call('my_purchase_invoices', ['from' => '2026-12-01', 'to' => '2026-12-31']));

        $out = $this->tools($mine->id)->call('my_purchase_invoices', ['from' => '2026-01-01', 'to' => '2026-12-31']);
        $this->assertSame(['count' => 2, 'before_vat_aed' => '3000.00', 'vat_aed' => '150.00', 'total_aed' => '3150.00'], $out['by_status']['posted']);
    }

    public function test_claude_calls_a_tool_and_answers_with_its_figure(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'k']);
        Http::fake(['api.anthropic.com/*' => Http::sequence()
            ->push(['content' => [
                ['type' => 'thinking', 'thinking' => '', 'signature' => 's'],
                ['type' => 'tool_use', 'id' => 'tu_1', 'name' => 'uae_gratuity', 'input' => ['basic_monthly_salary' => 9000, 'years_of_service' => 7]],
            ], 'stop_reason' => 'tool_use'])
            ->push(['content' => [['type' => 'text', 'text' => 'المكافأة 49,500 درهم.']], 'stop_reason' => 'end_turn'])]);

        $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'كم مكافأة نهاية الخدمة لسبع سنوات وراتب أساسي 9000؟']], 'depth' => 'medium', 'mode' => 'chat'])
            ->assertOk()
            ->assertJsonPath('answer', 'المكافأة 49,500 درهم.')
            ->assertJsonPath('tools.0.name', 'uae_gratuity')
            ->assertJsonPath('tools.0.label_ar', 'حاسبة مكافأة نهاية الخدمة')
            ->assertJsonPath('tools.0.ok', true);

        $sent = Http::recorded()->map(fn ($pair) => $pair[0]->data())->values();
        $this->assertCount(2, $sent);
        $this->assertContains('uae_gratuity', array_column($sent[0]['tools'], 'name'));
        $this->assertNotContains('my_purchase_invoices', array_column($sent[0]['tools'], 'name'));
        $this->assertStringContainsString('استدعِ الأداة', $sent[0]['system']);
        // The thinking block goes back unchanged, then the tool's result.
        $this->assertSame('thinking', $sent[1]['messages'][1]['content'][0]['type']);
        $result = $sent[1]['messages'][2]['content'][0];
        $this->assertSame('tool_result', $result['type']);
        $this->assertSame('tu_1', $result['tool_use_id']);
        $this->assertStringContainsString('"gratuity_aed":"49500.00"', $result['content']);
    }

    public function test_the_last_round_forbids_more_tools(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'k']);
        $call = ['content' => [['type' => 'tool_use', 'id' => 't', 'name' => 'dubai_transfer_fee', 'input' => ['sale_price' => 1000000]]], 'stop_reason' => 'tool_use'];
        Http::fake(['api.anthropic.com/*' => tap(Http::sequence(), function ($seq) use ($call) { for ($i = 0; $i < NajemTools::MAX_ROUNDS; $i++) { $seq->push($call); } })
            ->push(['content' => [['type' => 'text', 'text' => '40,000 درهم']], 'stop_reason' => 'end_turn'])]);

        $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'رسوم نقل بيت بمليون؟']], 'depth' => 'low', 'mode' => 'chat'])
            ->assertOk()->assertJsonPath('answer', '40,000 درهم');

        $sent = Http::recorded()->map(fn ($pair) => $pair[0]->data())->values();
        $this->assertCount(NajemTools::MAX_ROUNDS + 1, $sent);
        $this->assertArrayNotHasKey('tool_choice', $sent[0]);
        $this->assertSame(['type' => 'none'], $sent[NajemTools::MAX_ROUNDS]['tool_choice']);
    }

    public function test_a_call_refused_for_a_missing_figure_is_not_shown(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'k']);
        Http::fake(['api.anthropic.com/*' => Http::sequence()
            ->push(['content' => [
                ['type' => 'tool_use', 'id' => 't1', 'name' => 'dubai_transfer_fee', 'input' => ['sale_price' => 0]],
                ['type' => 'tool_use', 'id' => 't2', 'name' => 'trn_format_check', 'input' => ['trn' => '100123456789012']],
                ['type' => 'tool_use', 'id' => 't3', 'name' => 'date_add_days', 'input' => ['start_date' => 'غداً', 'days' => 3]],
            ], 'stop_reason' => 'tool_use'])
            ->push(['content' => [['type' => 'text', 'text' => 'الرسوم 4% من سعر البيع. ما السعر؟']], 'stop_reason' => 'end_turn'])]);

        $tools = $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'كم رسوم نقل ملكية عقار في دبي؟']], 'depth' => 'low', 'mode' => 'chat'])
            ->assertOk()->json('tools');

        // The refused price is hidden; a call that ran stays, and so does a different failure.
        $this->assertSame(['trn_format_check', 'date_add_days'], array_column($tools, 'name'));
        $this->assertSame([true, false], array_column($tools, 'ok'));
        // The model still got the refusal, so it knows to ask.
        $this->assertStringContainsString('ask the person', json_encode(Http::recorded()[1][0]->data(), JSON_UNESCAPED_UNICODE));
    }

    public function test_openai_gemini_and_openrouter_run_the_same_loop(): void
    {
        config(['najem_llm.providers.openai.key' => 'o']);
        Http::fake(['api.openai.com/*' => Http::sequence()
            ->push(['output' => [
                ['type' => 'reasoning', 'id' => 'r1', 'encrypted_content' => 'x'],
                ['type' => 'function_call', 'call_id' => 'c1', 'name' => 'uae_vat', 'arguments' => '{"amount":1000,"includes_vat":false}'],
            ]])
            ->push(['output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => 'الضريبة 50 درهم']]]]])]);
        $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'ضريبة 1000؟']], 'depth' => 'low', 'mode' => 'chat'])
            ->assertOk()->assertJsonPath('answer', 'الضريبة 50 درهم')->assertJsonPath('tools.0.name', 'uae_vat');
        Http::assertSent(fn (Request $r) => collect($r->data()['input'] ?? [])->contains(fn ($i) => ($i['type'] ?? null) === 'function_call_output' && $i['call_id'] === 'c1' && str_contains($i['output'], '"vat_aed":"50.00"')));

        config(['najem_llm.providers.openai.key' => null, 'najem_llm.providers.gemini.key' => 'g']);
        Http::fake(['generativelanguage.googleapis.com/*' => Http::sequence()
            ->push(['candidates' => [['content' => ['parts' => [['functionCall' => ['name' => 'dubai_transfer_fee', 'args' => ['sale_price' => 500000]], 'thoughtSignature' => 'sig']]]]]])
            ->push(['candidates' => [['content' => ['parts' => [['text' => '20,000 درهم']]]]]])]);
        $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'رسوم النقل؟']], 'depth' => 'low', 'mode' => 'chat'])
            ->assertOk()->assertJsonPath('answer', '20,000 درهم');
        Http::assertSent(fn (Request $r) => ($r->data()['contents'][1]['parts'][0]['thoughtSignature'] ?? null) === 'sig'
            && ($r->data()['contents'][2]['parts'][0]['functionResponse']['response']['transfer_fee_aed'] ?? null) === '20000.00');

        config(['najem_llm.providers.gemini.key' => null, 'najem_llm.providers.openrouter.key' => 'r']);
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(['choices' => [['message' => ['role' => 'assistant', 'content' => null, 'tool_calls' => [['id' => 'k1', 'type' => 'function', 'function' => ['name' => 'trn_format_check', 'arguments' => '{"trn":"123"}']]]]]]])
            ->push(['choices' => [['message' => ['role' => 'assistant', 'content' => 'الرقم ناقص']]]])]);
        $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'هل 123 رقم ضريبي صحيح؟']], 'depth' => 'low', 'mode' => 'chat'])
            ->assertOk()->assertJsonPath('answer', 'الرقم ناقص')->assertJsonPath('tools.0.ok', true);
        Http::assertSent(fn (Request $r) => collect($r->data()['messages'] ?? [])->contains(fn ($m) => ($m['role'] ?? null) === 'tool' && $m['tool_call_id'] === 'k1'));
    }
}

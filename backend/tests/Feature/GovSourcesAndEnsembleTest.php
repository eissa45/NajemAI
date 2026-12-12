<?php

namespace Tests\Feature;

use App\Services\GovSources\UaeSources;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class GovSourcesAndEnsembleTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['najem_orchestrator.token' => 'test-token']);
        Cache::flush();
        // No DNS in tests: every listed host counts as public.
        $this->app->bind(UaeSources::class, fn () => new class extends UaeSources
        {
            protected function publicHost(string $host): bool
            {
                return true;
            }
        });
    }

    private function headers(): array
    {
        return ['Authorization' => 'Bearer test-token'];
    }

    public function test_only_listed_official_sites_over_https_can_be_read(): void
    {
        $sources = app(UaeSources::class);
        $this->assertSame('tax.gov.ae', $sources->sourceOf('https://tax.gov.ae/en/taxes/vat.aspx')['domain']);
        $this->assertSame('tax.gov.ae', $sources->sourceOf('https://www.tax.gov.ae/ar')['domain']);
        // The most specific listing names the entity.
        $this->assertSame('dlp.dubai.gov.ae', $sources->sourceOf('https://dlp.dubai.gov.ae/ar/pages/default.aspx')['domain']);

        foreach ([
            'http://tax.gov.ae/',                 // not https
            'https://tax.gov.ae.evil.com/',       // look-alike
            'https://eviltax.gov.ae/',            // not a subdomain
            'https://user@tax.gov.ae/',           // credentials in the address
            'https://tax.gov.ae:8443/',           // other port
            'https://example.com/',
            'file:///etc/passwd',
        ] as $url) {
            $this->assertNull($sources->sourceOf($url), $url);
            $this->assertArrayHasKey('error', $sources->fetch($url));
        }
    }

    public function test_questions_are_routed_to_the_entity_that_answers_them(): void
    {
        $sources = app(UaeSources::class);
        $this->assertSame('tax.gov.ae', $sources->relevant('كيف أسجل في ضريبة القيمة المضافة؟')[0]['domain']);
        $this->assertContains('dubailand.gov.ae', array_column($sources->relevant('زيادة الإيجار في دبي وإيجاري'), 'domain'));
        $this->assertContains('mohre.gov.ae', array_column($sources->relevant('حساب مكافأة نهاية الخدمة للعامل'), 'domain'));
        // Nothing specific: the official portal and the federal legislation platform.
        $this->assertSame(['u.ae', 'uaelegislation.gov.ae'], array_column($sources->relevant('سؤال عام'), 'domain'));
    }

    public function test_najem_bot_reads_the_official_page_and_cites_it(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'k', 'najem_llm.order' => ['anthropic']]);
        Http::fake([
            'api.anthropic.com/*' => Http::sequence()
                ->push(['content' => [['type' => 'tool_use', 'id' => 't1', 'name' => 'uae_gov_directory', 'input' => ['question' => 'ضريبة القيمة المضافة']]], 'stop_reason' => 'tool_use'])
                ->push(['content' => [['type' => 'tool_use', 'id' => 't2', 'name' => 'uae_gov_source', 'input' => ['url' => 'https://tax.gov.ae/ar/taxes/vat.aspx']]], 'stop_reason' => 'tool_use'])
                ->push(['content' => [['type' => 'text', 'text' => 'حد التسجيل الإلزامي 375,000 درهم (الهيئة الاتحادية للضرائب، https://tax.gov.ae/ar/taxes/vat.aspx).']], 'stop_reason' => 'end_turn']),
            'tax.gov.ae/*' => Http::response('<html><head><title>ضريبة القيمة المضافة</title><script>x()</script></head><body><nav>قائمة</nav><h1>ضريبة القيمة المضافة</h1><p>يجب التسجيل إذا تجاوزت التوريدات الخاضعة للضريبة 375,000 درهم.</p></body></html>', 200, ['Content-Type' => 'text/html; charset=utf-8']),
        ]);

        $reply = $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'متى يجب التسجيل في ضريبة القيمة المضافة؟']], 'depth' => 'low', 'mode' => 'chat', 'assistant' => 'gov'], $this->headers())
            ->assertOk()->assertJsonPath('assistant', 'gov');

        $official = collect($reply->json('sources'))->firstWhere('url', 'https://tax.gov.ae/ar/taxes/vat.aspx');
        $this->assertNotNull($official);
        $this->assertStringContainsString('الهيئة الاتحادية للضرائب', $official['name']);
        $this->assertStringContainsString('375,000', $official['excerpt']);
        $this->assertStringNotContainsString('x()', $official['excerpt']);
        $this->assertContains('uae_gov_source', array_column($reply->json('tools'), 'name'));

        // The model was told to use the official sources.
        $first = Http::recorded(fn (HttpRequest $r) => str_contains($r->url(), 'anthropic'))->values()[0][0]->data();
        $this->assertStringContainsString('uae_gov_directory', json_encode($first['tools'], JSON_UNESCAPED_UNICODE));
        $this->assertStringContainsString('uae_gov_directory لتعرف الجهة الرسمية', json_encode($first['system'], JSON_UNESCAPED_UNICODE));
    }

    public function test_a_page_off_the_list_is_refused_even_when_the_model_asks(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'k', 'najem_llm.order' => ['anthropic']]);
        Http::fake([
            'api.anthropic.com/*' => Http::sequence()
                ->push(['content' => [['type' => 'tool_use', 'id' => 't1', 'name' => 'uae_gov_source', 'input' => ['url' => 'https://169.254.169.254/latest/meta-data']]], 'stop_reason' => 'tool_use'])
                ->push(['content' => [['type' => 'text', 'text' => 'لم أجد صفحة رسمية.']], 'stop_reason' => 'end_turn']),
            '*' => Http::response('should not be fetched', 200),
        ]);

        $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'سؤال']], 'depth' => 'low', 'mode' => 'chat'], $this->headers())->assertOk();
        Http::assertNotSent(fn (HttpRequest $r) => str_contains($r->url(), '169.254'));
    }

    public function test_new_chat_asks_every_active_model_and_merges_their_drafts(): void
    {
        config([
            'najem_llm.providers.anthropic.key' => 'a', 'najem_llm.providers.openai.key' => 'o',
            'najem_llm.order' => ['anthropic', 'openai'],
        ]);
        Http::fake([
            'api.anthropic.com/*' => Http::sequence()
                ->push(['content' => [['type' => 'text', 'text' => 'مسودة أولى']], 'stop_reason' => 'end_turn'])
                ->push(['content' => [['type' => 'text', 'text' => 'الإجابة النهائية المدمجة']], 'stop_reason' => 'end_turn']),
            'api.openai.com/*' => Http::response(['output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => 'مسودة ثانية']]]]]),
        ]);

        $reply = $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'اكتب خطة تسويق']], 'depth' => 'low', 'mode' => 'chat', 'assistant' => 'all'], $this->headers())
            ->assertOk()->assertJsonPath('answer', 'الإجابة النهائية المدمجة')->assertJsonPath('assistant', 'all');
        $this->assertCount(2, $reply->json('models'));

        // The merge saw both drafts and was not offered tools again.
        $merge = Http::recorded(fn (HttpRequest $r) => str_contains($r->url(), 'anthropic'))->values()[1][0]->data();
        $system = json_encode($merge['system'], JSON_UNESCAPED_UNICODE);
        $this->assertStringContainsString('مسودة أولى', $system);
        $this->assertStringContainsString('مسودة ثانية', $system);
        $this->assertArrayNotHasKey('tools', $merge);
        // New chat is not grounded in the government sources tools.
        $this->assertStringNotContainsString('uae_gov_source', json_encode(Http::recorded(fn (HttpRequest $r) => str_contains($r->url(), 'anthropic'))->values()[0][0]->data()['tools'] ?? []));
    }

    public function test_with_one_model_new_chat_is_a_single_answer(): void
    {
        config(['najem_llm.providers.openai.key' => 'o', 'najem_llm.order' => ['openai']]);
        Http::fake(['api.openai.com/*' => Http::response(['output' => [['type' => 'message', 'content' => [['type' => 'output_text', 'text' => 'إجابة']]]]])]);

        $this->postJson('/api/v1/chat', ['messages' => [['role' => 'user', 'content' => 'مرحبا']], 'depth' => 'low', 'mode' => 'chat', 'assistant' => 'all'], $this->headers())
            ->assertOk()->assertJsonPath('answer', 'إجابة')->assertJsonCount(1, 'models');
        Http::assertSentCount(1);
    }
}

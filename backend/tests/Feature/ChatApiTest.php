<?php

namespace Tests\Feature;

use App\Models\ChatLog;
use App\Models\MemoryFile;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;
use ZipArchive;

class ChatApiTest extends TestCase
{
    use RefreshDatabase;

    private const EID = '784-1990-1234567-1';

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'najem_llm.order' => ['anthropic', 'openai', 'gemini'],
            'najem_llm.providers.anthropic.key' => null,
            'najem_llm.providers.openai.key' => null,
            'najem_llm.providers.gemini.key' => null,
        ]);
    }

    private function ask(string $text, array $extra = []): \Illuminate\Testing\TestResponse
    {
        return $this->postJson('/api/v1/chat', array_merge([
            'messages' => [['role' => 'user', 'content' => $text]],
            'depth' => 'medium',
            'mode' => 'chat',
        ], $extra));
    }

    public function test_without_a_provider_it_answers_from_the_sources_and_says_so(): void
    {
        Http::fake();

        $this->ask('ما هي شروط الدفع في عرض السعر؟', [
            'attachments' => [['name' => 'عرض.txt', 'text' => "عرض سعر توريد\nشروط الدفع: ثلاثون يوماً من تاريخ الفاتورة"]],
        ])
            ->assertOk()
            ->assertJsonPath('provider', 'extractive')
            ->assertJsonPath('sources.0.name', 'عرض.txt')
            ->assertJsonPath('agents.0.id', fn ($id) => is_string($id));

        $this->assertStringContainsString('لم يُضبط نموذج لغوي', $this->ask('شروط الدفع')->json('answer'));
        Http::assertNothingSent();
        $this->assertSame(2, ChatLog::count());
    }

    public function test_claude_gets_masked_text_with_the_depth_effort_and_fallbacks(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'test-key']);
        Http::fake(['api.anthropic.com/*' => Http::response([
            'content' => [['type' => 'thinking', 'thinking' => ''], ['type' => 'text', 'text' => 'مرحباً، تم.']],
            'stop_reason' => 'end_turn',
        ])]);

        $this->ask('صاحب الهوية '.self::EID.' يسأل عن رصيده', ['depth' => 'max'])
            ->assertOk()
            ->assertJsonPath('provider', 'anthropic')
            ->assertJsonPath('provider_label', 'Claude')
            ->assertJsonPath('answer', 'مرحباً، تم.')
            ->assertJsonPath('masked', true);

        Http::assertSent(function (Request $request) {
            $body = $request->data();

            return $request->url() === 'https://api.anthropic.com/v1/messages'
                && $request->hasHeader('x-api-key', 'test-key')
                && $request->hasHeader('anthropic-version', '2026-10-21')
                && $body['model'] === 'claude-opus-5-5'
                && $body['output_config']['effort'] === 'xhigh'
                && $body['thinking'] === ['type' => 'adaptive']
                && $body['fallbacks'] === 'default'
                && ! str_contains(json_encode($body, JSON_UNESCAPED_UNICODE), '1234567')
                && str_contains($body['messages'][0]['content'], '784-****-*******-1');
        });
        $this->assertTrue(ChatLog::first()->masked);
    }

    public function test_a_failing_provider_hands_over_to_the_next_one(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'a', 'najem_llm.providers.openai.key' => 'o', 'najem_llm.providers.gemini.key' => 'g']);
        Http::fake([
            'api.anthropic.com/*' => Http::response(['type' => 'error', 'error' => ['type' => 'overloaded_error', 'message' => 'secret detail']], 529),
            'api.openai.com/*' => Http::response(['output' => [
                ['type' => 'reasoning', 'summary' => []],
                ['type' => 'message', 'content' => [['type' => 'output_text', 'text' => 'إجابة OpenAI']]],
            ]]),
        ]);

        $response = $this->ask('اكتب خطة تسويق')->assertOk()->assertJsonPath('provider', 'openai')->assertJsonPath('answer', 'إجابة OpenAI');
        $this->assertStringNotContainsString('secret detail', $response->getContent());
    }

    public function test_the_chosen_provider_goes_first_and_gemini_text_is_read(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'a', 'najem_llm.providers.gemini.key' => 'g']);
        Http::fake(['generativelanguage.googleapis.com/*' => Http::response([
            'candidates' => [['content' => ['role' => 'model', 'parts' => [['text' => 'إجابة ', 'thought' => true], ['text' => 'جيميناي']]]]],
        ])]);

        $this->ask('لخّص', ['provider' => 'gemini', 'depth' => 'low'])->assertOk()->assertJsonPath('answer', 'جيميناي');

        Http::assertSent(fn (Request $r) => str_contains($r->url(), '/v1beta/models/gemini-4-hydrogen:generateContent') && $r->hasHeader('x-goog-api-key', 'g'));
        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), 'anthropic'));
    }

    public function test_by_default_a_legal_question_is_answered_from_the_organisation_memory_on_the_cloud(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('memory/lease.txt', "عقد الإيجار\nيلتزم المستأجر بإخطار المؤجر قبل تسعين يوماً من انتهاء العقد. هوية المستأجر ".self::EID);
        MemoryFile::create(['original_name' => 'عقد الإيجار.txt', 'stored_path' => 'memory/lease.txt', 'extension' => 'txt', 'size' => 100, 'sha256' => str_repeat('b', 64)]);
        config(['najem_llm.order' => ['openai'], 'najem_llm.providers.openai.key' => 'o']);
        Http::fake([
            'api.openai.com/*' => Http::response(['output' => [
                ['type' => 'message', 'content' => [['type' => 'output_text', 'text' => 'إخطار قبل تسعين يوماً [1]']]],
            ]]),
            '*' => Http::response([], 500),
        ]);

        $this->ask('ما مدة إخطار المؤجر قبل انتهاء عقد الإيجار؟ هل أرفع دعوى أمام المحكمة؟')
            ->assertOk()
            ->assertJsonPath('legal_context', true)
            ->assertJsonPath('provider', 'openai')
            ->assertJsonPath('sources.0.name', 'عقد الإيجار.txt');

        Http::assertSent(function (Request $r) {
            $body = json_encode($r->data(), JSON_UNESCAPED_UNICODE);

            return str_contains($r->url(), 'api.openai.com')
                && str_contains($body, 'ذاكرة المنشأة')
                && str_contains($body, 'تسعين يوماً')
                && ! str_contains($body, self::EID);
        });
        Http::assertNotSent(fn (Request $r) => str_contains($r->url(), '127.0.0.1:11434'));
    }

    public function test_a_sensitive_conversation_never_reaches_a_cloud_model(): void
    {
        config(['najem_llm.providers.anthropic.key' => 'a', 'najem_llm.providers.openai.key' => 'o']);
        Http::fake(['127.0.0.1:11434/*' => Http::response(['error' => 'model not found'], 404), '*' => Http::response([], 500)]);

        $this->ask('راتب الموظف أحمد 18,000 درهم، صِغ له خطاب زيادة', ['private' => true, 'attachments' => [['name' => 'رواتب.txt', 'text' => 'سلم الرواتب: الدرجة الخامسة 18,000 درهم']]])
            ->assertOk()
            ->assertJsonPath('private', true)
            ->assertJsonPath('provider', 'extractive')
            ->assertJsonPath('answer', fn (string $a) => str_contains($a, 'داخل خادم نجم'));

        Http::assertNotSent(fn (Request $r) => ! str_contains($r->url(), '127.0.0.1:11434'));
    }

    public function test_cards_mobiles_and_emails_are_masked_but_tax_numbers_are_kept(): void
    {
        $privacy = app(\App\Services\PrivacyGuardService::class);
        $text = 'البطاقة 4111 1111 1111 1111 والجوال +971 50 123 4567 أو 0551234567، البريد ahmed.ali@gulf-supply.ae، الرقم الضريبي 100234567890003، الفاتورة INV-2026-0042 بمبلغ 55,000 درهم';
        $masked = $privacy->mask($text);

        $this->assertStringContainsString('**** **** **** 1111', $masked);
        $this->assertStringNotContainsString('4111 1111', $masked);
        $this->assertStringContainsString('+971 5* *** **67', $masked);
        $this->assertStringNotContainsString('0551234567', $masked);
        $this->assertStringContainsString('a***@gulf-supply.ae', $masked);
        $this->assertStringContainsString('100234567890003', $masked);
        $this->assertStringContainsString('INV-2026-0042', $masked);
        $this->assertStringContainsString('55,000', $masked);
        $this->assertSame(1, $privacy->findings($text)['card']);
        $this->assertSame(2, $privacy->findings($text)['mobile']);
        // A long number that fails the card check stays.
        $this->assertSame('رقم الشحنة 1234567890123', $privacy->mask('رقم الشحنة 1234567890123'));
    }

    public function test_with_the_local_route_a_legal_question_never_reaches_a_cloud_model(): void
    {
        config(['najem_llm.legal_route' => 'local', 'najem_llm.providers.anthropic.key' => 'a', 'najem_llm.providers.openai.key' => 'o']);
        Http::fake(['127.0.0.1:11434/*' => Http::response(['error' => 'model not found'], 404), '*' => Http::response([], 500)]);

        $this->ask('هل أرفع دعوى أمام المحكمة بسبب العقد؟')
            ->assertOk()
            ->assertJsonPath('legal_context', true)
            ->assertJsonPath('provider', 'extractive')
            ->assertJsonPath('answer', fn (string $a) => str_contains($a, 'سؤال قانوني'));

        Http::assertNotSent(fn (Request $r) => ! str_contains($r->url(), '127.0.0.1:11434'));
    }

    public function test_with_the_local_route_legal_history_or_files_keep_a_plain_follow_up_off_the_cloud(): void
    {
        config(['najem_llm.legal_route' => 'local', 'najem_llm.providers.anthropic.key' => 'a', 'najem_llm.providers.openai.key' => 'o']);
        Http::fake(['127.0.0.1:11434/*' => Http::response(['error' => 'model not found'], 404), '*' => Http::response([], 500)]);

        $this->ask('اختصرها في ثلاث نقاط', ['messages' => [
            ['role' => 'user', 'content' => 'اكتب صحيفة دعوى ضد المقاول'],
            ['role' => 'assistant', 'content' => 'هذه مسودة الصحيفة…'],
            ['role' => 'user', 'content' => 'اختصرها في ثلاث نقاط'],
        ]])->assertOk()->assertJsonPath('legal_context', true);

        $this->ask('لخص الملف المرفق', ['attachments' => [['name' => 'ملف القضية.docx', 'text' => 'مذكرة دفاع مقدمة من المدعى عليه']]])
            ->assertOk()->assertJsonPath('legal_context', true);

        $this->ask('أريد الطعن بالنقض في هذا الحكم')->assertOk()->assertJsonPath('legal_context', true);

        Http::assertNotSent(fn (Request $r) => ! str_contains($r->url(), '127.0.0.1:11434'));
    }

    public function test_ordinary_words_near_legal_ones_stay_on_the_cloud(): void
    {
        Http::fake();

        foreach (['كم يتقاضى المحاسب راتباً في دبي؟', 'ماذا يحدث بعد انقضاء مدة الضمان؟', 'اقترح تصميماً جذاباً للإعلان'] as $question) {
            $this->ask($question)->assertOk()->assertJsonPath('legal_context', false);
        }
    }

    public function test_memory_files_ground_the_answer(): void
    {
        Storage::fake('local');
        Storage::disk('local')->put('memory/abc.txt', "سياسة الإجازات\nيستحق الموظف ثلاثين يوماً إجازة سنوية مدفوعة بعد سنة خدمة.");
        MemoryFile::create(['original_name' => 'سياسة الموارد البشرية.txt', 'stored_path' => 'memory/abc.txt', 'extension' => 'txt', 'size' => 100, 'sha256' => str_repeat('a', 64)]);
        Http::fake();

        $this->ask('كم يوم الإجازة السنوية للموظف؟', ['mode' => 'search'])
            ->assertOk()
            ->assertJsonPath('sources.0.name', 'سياسة الموارد البشرية.txt')
            ->assertJsonPath('sources.0.excerpt', fn (string $e) => str_contains($e, 'ثلاثين يوماً'));
    }

    public function test_office_files_are_read_and_masked(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'docx');
        $zip = new ZipArchive;
        $zip->open($path, ZipArchive::OVERWRITE);
        $zip->addFromString('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>عقد إيجار</w:t></w:r></w:p><w:p><w:r><w:t>هوية المستأجر '.self::EID.'</w:t></w:r></w:p></w:body></w:document>');
        $zip->close();

        $this->post('/api/v1/chat/extract', ['file' => new UploadedFile($path, 'عقد.docx', null, null, true)], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('text', "عقد إيجار\nهوية المستأجر 784-****-*******-1");

        $this->post('/api/v1/chat/extract', ['file' => UploadedFile::fake()->create('x.exe', 1)], ['Accept' => 'application/json'])->assertStatus(422);
    }

    public function test_performance_sums_chats_by_day_and_provider(): void
    {
        Http::fake();
        $this->ask('مرحبا');
        $this->ask('شكرا');

        $this->getJson('/api/v1/performance?days=7')
            ->assertOk()
            ->assertJsonCount(7, 'series')
            ->assertJsonPath('series.6.chats', 2)
            ->assertJsonPath('chat.count', 2)
            ->assertJsonPath('chat.by_provider.extractive', 2);

        $this->getJson('/api/v1/performance?days=5')->assertStatus(422);
    }

    public function test_openrouter_answers_with_a_key_from_the_admin_panel(): void
    {
        $this->putJson('/api/v1/admin/provider-keys/openrouter', ['key' => 'sk-or-v1-'.str_repeat('a', 32)])
            ->assertOk()->assertJsonPath('data.3.provider', 'openrouter')->assertJsonPath('data.3.label', 'OpenRouter')
            ->assertJsonPath('data.3.source', 'admin')->assertJsonPath('data.3.last4', 'aaaa');
        Http::fake(['openrouter.ai/*' => Http::response(['choices' => [['message' => ['role' => 'assistant', 'content' => 'إجابة OpenRouter']]]])]);

        $this->ask('لخّص', ['provider' => 'openrouter', 'depth' => 'max'])->assertOk()
            ->assertJsonPath('provider', 'openrouter')->assertJsonPath('provider_label', 'OpenRouter')
            ->assertJsonPath('model', 'openrouter/auto')->assertJsonPath('answer', 'إجابة OpenRouter');

        Http::assertSent(fn (Request $r) => $r->url() === 'https://openrouter.ai/api/v1/chat/completions'
            && $r->hasHeader('Authorization', 'Bearer sk-or-v1-'.str_repeat('a', 32))
            && $r['model'] === 'openrouter/auto' && $r['messages'][0]['role'] === 'system'
            && $r['reasoning'] === ['effort' => 'high']);
    }

    public function test_openrouter_asks_again_for_what_a_small_balance_can_afford(): void
    {
        config(['najem_llm.providers.openrouter.key' => 'or-key']);
        Http::fake(['openrouter.ai/*' => Http::sequence()
            ->push(['error' => ['code' => 402, 'message' => 'This request requires more credits, or fewer max_tokens. You requested up to 16000 tokens, but can only afford 1297.']], 402)
            ->push(['choices' => [['message' => ['content' => 'إجابة قصيرة']]]])]);

        $this->ask('لخّص', ['provider' => 'openrouter'])->assertOk()->assertJsonPath('provider', 'openrouter')->assertJsonPath('answer', 'إجابة قصيرة');

        Http::assertSentCount(2);
        Http::assertSent(fn (Request $r) => $r['max_tokens'] === 1297);
    }
}

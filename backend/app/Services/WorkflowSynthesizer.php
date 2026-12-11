<?php

namespace App\Services;

/**
 * Turns a natural-language request into the mandatory six-stage pipeline:
 * trigger → privacy_guard → agent_core → decision_gate → system_sync → notification.
 *
 * lib/agents/semanticRouter.ts builds the same DAG in the browser for an
 * instant preview; this server result is the one that is stored and run.
 */
final class WorkflowSynthesizer
{
    public function __construct(
        private readonly AgentCatalogService $catalog,
        private readonly PrivacyGuardService $privacy,
    ) {}

    /**
     * @param  list<string>  $pinned
     * @return array<string, mixed>
     */
    public function synthesize(string $prompt, bool $forceLocal = false, ?int $thresholdAed = null, array $pinned = []): array
    {
        $routing = $this->catalog->routing();
        $threshold = $thresholdAed ?? (int) config('najem_orchestrator.approval_threshold_aed', $routing['threshold_aed']);
        $legalHits = $this->catalog->legalKeywords($prompt);
        $agents = $this->catalog->select($prompt, $pinned);
        $local = $forceLocal || $legalHits !== [];

        // 'ollama_local' stays as the stored marker of a legal workflow (saved rows and the plan
        // check use it); such a workflow runs on the cloud models grounded in the organisation's memory.
        $engine = $local
            ? [
                'mode' => 'ollama_local',
                'model' => 'org-memory',
                'badge_ar' => 'قانوني · ذاكرة المنشأة',
                'reason' => $forceLocal ? 'forced' : 'legal_context',
            ]
            : ['mode' => 'cloud', 'model' => null, 'badge_ar' => 'سحابي', 'reason' => 'default'];

        $stages = [
            ['order' => 1, 'key' => 'trigger', 'title_ar' => 'المشغّل', 'title_en' => 'Trigger',
                'detail_ar' => 'رفع ملف أو استدعاء Webhook', 'config' => ['sources' => ['upload', 'webhook']]],
            ['order' => 2, 'key' => 'privacy_guard', 'title_ar' => 'حارس الخصوصية', 'title_en' => 'Privacy Guard',
                'detail_ar' => 'إخفاء رقم الهوية الإماراتية والآيبان قبل أي معالجة', 'config' => ['mask' => ['emirates_id', 'uae_iban']]],
            ['order' => 3, 'key' => 'agent_core', 'title_ar' => 'نواة الوكلاء', 'title_en' => 'Agent Core',
                'detail_ar' => count($agents).' وكيل متخصص', 'config' => ['engine' => $engine['mode'], 'model' => $engine['model'], 'agents' => array_column($agents, 'id')]],
            ['order' => 4, 'key' => 'decision_gate', 'title_ar' => 'بوابة القرار', 'title_en' => 'Decision Gate',
                'detail_ar' => $threshold === 0
                    ? 'بدون سقف: اعتماد تلقائي لكل المبالغ'
                    : 'حتى '.number_format($threshold).' درهم اعتماد تلقائي، وما فوقها تصعيد واتساب للإدارة',
                'config' => ['threshold_aed' => $threshold, 'at_or_below' => InvoiceCalculator::AUTO_PASS, 'above' => InvoiceCalculator::ESCALATE_WHATSAPP]],
            ['order' => 5, 'key' => 'system_sync', 'title_ar' => 'مزامنة الأنظمة', 'title_en' => 'System Sync',
                'detail_ar' => 'ترحيل قيود متوازنة إلى دفتر الأستاذ', 'config' => ['target' => 'ledger']],
            ['order' => 6, 'key' => 'notification', 'title_ar' => 'الإشعار', 'title_en' => 'Notification',
                'detail_ar' => 'قنواتك المربوطة: البريد وواتساب وعنوان Webhook، ولوحة المتابعة', 'config' => ['channels' => ['email', 'whatsapp', 'webhook', 'dashboard']]],
        ];

        return [
            'prompt_masked' => $this->privacy->mask($prompt),
            'legal_context' => $legalHits !== [],
            'legal_keywords' => $legalHits,
            'engine' => $engine,
            'agents' => array_map(fn (array $agent): array => [
                'id' => $agent['id'],
                'company' => $agent['company'],
                'domain' => $agent['domain'],
                'name_ar' => $agent['name_ar'],
                'name_en' => $agent['name_en'],
                'engine' => $agent['engine'],
                'score' => $agent['score'],
                'matched' => $agent['matched'],
                'skills' => $agent['skills'] ?? [],
            ], $agents),
            'threshold_aed' => $threshold,
            'stages' => $stages,
            'edges' => [['trigger', 'privacy_guard'], ['privacy_guard', 'agent_core'], ['agent_core', 'decision_gate'],
                ['decision_gate', 'system_sync'], ['system_sync', 'notification']],
        ];
    }
}

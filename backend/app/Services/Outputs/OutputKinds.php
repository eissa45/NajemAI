<?php

namespace App\Services\Outputs;

use App\Services\Docs\ArabicText;

/**
 * Sorts an automation result into the shelf a person looks for it on: contracts, invoices,
 * minutes, reports, tasks or audio. Plain word matching on the workflow's name and request.
 */
final class OutputKinds
{
    public const LABELS = [
        'contracts' => ['ar' => 'العقود والاتفاقيات', 'en' => 'Contracts'],
        'invoices' => ['ar' => 'الفواتير والمدفوعات', 'en' => 'Invoices and payments'],
        'minutes' => ['ar' => 'المحاضر والاجتماعات', 'en' => 'Minutes and meetings'],
        'reports' => ['ar' => 'التقارير والملخصات', 'en' => 'Reports and summaries'],
        'tasks' => ['ar' => 'المهام والمتابعة', 'en' => 'Tasks and follow-up'],
        'media' => ['ar' => 'الصوت والوسائط', 'en' => 'Audio and media'],
        'other' => ['ar' => 'نتائج أخرى', 'en' => 'Other results'],
    ];

    // Checked in order: a "contract invoice review" is about the contract first.
    private const WORDS = [
        'contracts' => ['عقد', 'عقود', 'اتفاقي', 'بنود', 'تعاقد', 'contract', 'agreement', 'clause'],
        'invoices' => ['فاتور', 'فواتير', 'دفع', 'مدفوع', 'سداد', 'ضريب', 'invoice', 'payment', 'vat', 'receipt', 'bill'],
        'minutes' => ['محضر', 'محاضر', 'اجتماع', 'تسجيل', 'minutes', 'meeting', 'recording'],
        'reports' => ['تقرير', 'تقارير', 'ملخص', 'تلخيص', 'تحليل', 'فهرس', 'report', 'summary', 'analysis', 'index'],
        'tasks' => ['مهمه', 'مهام', 'متابعه', 'تذكير', 'task', 'follow', 'reminder'],
        'media' => ['صوت', 'صوتي', 'فيديو', 'audio', 'video', 'voice'],
    ];

    /** The six workspace automations each fill one shelf. */
    private const AUTOMATIONS = [
        'meeting_minutes' => 'minutes',
        'booking_brief' => 'minutes',
        'doc_to_media' => 'media',
        'project_followup' => 'tasks',
        'voice_command' => 'tasks',
        'knowledge_index' => 'reports',
    ];

    public static function ofText(string ...$texts): string
    {
        $text = ArabicText::fold(mb_strtolower(implode(' ', $texts)));
        foreach (self::WORDS as $kind => $words) {
            foreach ($words as $word) {
                if (str_contains($text, ArabicText::fold($word))) {
                    return $kind;
                }
            }
        }

        return 'other';
    }

    public static function ofAutomation(string $key): string
    {
        return self::AUTOMATIONS[$key] ?? 'other';
    }

    public static function exists(string $kind): bool
    {
        return isset(self::LABELS[$kind]);
    }
}

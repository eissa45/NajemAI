<?php

namespace App\Services\Automations;

/**
 * The six workspace automations. Each is plain code over the tools (no paid API by default);
 * the agent role named here is the one whose tools it uses.
 */
final class AutomationCatalog
{
    public const ALL = [
        'meeting_minutes' => [
            'title_ar' => 'من التسجيل إلى محضر ومهام', 'title_en' => 'Recording to minutes and tasks',
            'description_ar' => 'بعد اكتمال تفريغ تسجيل: محضر فيه ملخص وقرارات ومهام، والمهام تُنشأ في المشاريع مربوطة بالتسجيل.',
            'role' => 'meetings', 'triggers' => ['transcript.completed'], 'engines' => ['transcription'],
            'settings' => ['project' => null, 'create_tasks' => true],
        ],
        'booking_brief' => [
            'title_ar' => 'من الحجز إلى ملف اجتماع', 'title_en' => 'Booking to meeting file',
            'description_ar' => 'عند كل حجز: ملف اجتماع بالتفاصيل وسجل الضيف والمستندات المتعلقة به، ومهمة تحضير قبل الموعد.',
            'role' => 'scheduling', 'triggers' => ['booking.created', 'booking.rescheduled', 'booking.cancelled'], 'engines' => [],
            'settings' => ['prep_task' => true],
        ],
        'doc_to_media' => [
            'title_ar' => 'من المستند إلى محتوى صوتي ومرئي', 'title_en' => 'Document to audio and visual content',
            'description_ar' => 'المستند الذي يحمل الوسم المحدد يُقرأ بصوت نجم، ويُولَّد له غلاف مصوّر إن كان خادم التوليد متصلاً.',
            'role' => 'voice', 'triggers' => ['doc.saved', 'doc.produce_requested'], 'engines' => ['speech'],
            'settings' => ['tag' => 'للنشر', 'voice' => 'ar', 'image' => false],
        ],
        'project_followup' => [
            'title_ar' => 'متابعة المشاريع', 'title_en' => 'Project follow-up',
            'description_ar' => 'كل صباح: تنبيه بالمهام المتأخرة والمستحقة غداً. وفي يوم محدد: تقرير تقدم أسبوعي في المستندات.',
            'role' => 'projects', 'triggers' => ['schedule.daily', 'task.changed'], 'engines' => [],
            'settings' => ['hour' => 8, 'report_weekday' => 1],
        ],
        'voice_command' => [
            'title_ar' => 'من الأمر الصوتي إلى إجراء', 'title_en' => 'Voice command to action',
            'description_ar' => 'أمر منطوق يُفرّغ ثم يُنفّذ: إنشاء مهمة أو ملاحظة، أو عرض مهامك ومواعيدك وتقدم المشاريع.',
            'role' => 'voice', 'triggers' => ['voice.command'], 'engines' => ['transcription'],
            'settings' => [],
        ],
        'knowledge_index' => [
            'title_ar' => 'تحديث فهرس المعرفة', 'title_en' => 'Knowledge index update',
            'description_ar' => 'يحدّث فهرس المستندات حسب الوسوم، ويضيف التفريغات إلى المعرفة، ويجعل مستندات مساحة العمل مصدراً لإجابات نجم بوت.',
            'role' => 'knowledge', 'triggers' => ['doc.saved', 'transcript.completed'], 'engines' => [],
            'settings' => ['chat_grounding' => true],
        ],
    ];

    public static function get(string $key): array
    {
        return ['key' => $key] + (self::ALL[$key] ?? ['triggers' => [], 'settings' => []]);
    }

    public static function exists(string $key): bool
    {
        return isset(self::ALL[$key]);
    }
}

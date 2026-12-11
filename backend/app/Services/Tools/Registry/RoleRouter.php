<?php

namespace App\Services\Tools\Registry;

/**
 * The six functional roles the workspace tools belong to, and which of them a request calls for.
 * Roles are added to Najem's existing agents, not new services: the agents chosen for a request
 * are offered the tools of the roles its words point to. Matching is plain keyword code (no model).
 */
final class RoleRouter
{
    public const PROMPT_AR = 'لديك أيضاً أدوات مساحة العمل (المستندات، المشاريع والمهام، المواعيد، التسجيلات والتفريغ، الصوت، الصور والفيديو). استخدمها لتنفيذ ما يطلبه المستخدم فعلاً واذكر ما تم بناءً على نتيجة الأداة فقط. إن رفضت الأداة لعدم الصلاحية أو لسياسة التكلفة فقل ذلك كما هو، ولا تدّعِ تنفيذ ما لم يُنفذ. لا تنشئ حجزاً أو مهمة لشخص آخر إلا إن طلب المستخدم ذلك صراحة.';

    public const ROLES = [
        'knowledge' => ['ar' => 'وكيل المعرفة', 'en' => 'Knowledge agent'],
        'projects' => ['ar' => 'وكيل المشاريع', 'en' => 'Projects agent'],
        'scheduling' => ['ar' => 'وكيل المواعيد', 'en' => 'Scheduling agent'],
        'meetings' => ['ar' => 'مساعد الاجتماعات', 'en' => 'Meetings assistant'],
        'voice' => ['ar' => 'مساعد المحتوى الصوتي', 'en' => 'Voice content assistant'],
        'visual' => ['ar' => 'مساعد المحتوى المرئي', 'en' => 'Visual content assistant'],
    ];

    private const KEYWORDS = [
        'knowledge' => ['مستند', 'مستندات', 'وثيقة', 'ملاحظة', 'ملاحظات', 'صفحة', 'معرفة', 'ابحث في', 'لخص', 'لخّص', 'ملخص', 'document', 'doc', 'note', 'notes', 'wiki', 'knowledge', 'summar'],
        'projects' => ['مشروع', 'مشاريع', 'مهمة', 'مهام', 'المتأخرة', 'متأخر', 'تقرير التقدم', 'كانبان', 'project', 'task', 'todo', 'overdue', 'kanban', 'progress'],
        'scheduling' => ['موعد', 'مواعيد', 'حجز', 'احجز', 'اجتماع', 'متاح', 'الإتاحة', 'أعد جدولة', 'ألغ الموعد', 'تقويم', 'booking', 'book', 'meeting', 'schedule', 'availability', 'calendar', 'appointment'],
        'meetings' => ['تسجيل', 'تفريغ', 'فرّغ', 'فرغ', 'محضر', 'اجتماع', 'تسجيلات', 'recording', 'transcri', 'minutes', 'meeting'],
        'voice' => ['صوت', 'تعليق صوتي', 'دبلجة', 'دبلج', 'اقرأ', 'بودكاست', 'voice', 'speech', 'tts', 'dub', 'narrat', 'podcast'],
        'visual' => ['صورة', 'صور', 'فيديو', 'تصميم', 'شعار', 'خلفية', 'image', 'picture', 'photo', 'video', 'visual', 'background'],
    ];

    /** @return list<string> */
    public static function rolesFor(string $request): array
    {
        $text = mb_strtolower($request);
        $roles = [];
        foreach (self::KEYWORDS as $role => $words) {
            foreach ($words as $word) {
                if (str_contains($text, $word)) {
                    $roles[] = $role;
                    break;
                }
            }
        }

        return $roles;
    }
}

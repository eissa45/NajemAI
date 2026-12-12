<?php

namespace App\Services\Bookings;

use App\Mail\NajemMail;
use App\Models\Booking;
use App\Models\BookingType;
use App\Models\User;
use App\Services\Notifications\Notifier;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Workspace;
use App\Services\Workspace\WorkspaceEvents;
use Carbon\CarbonImmutable;
use DateTimeZone;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

/**
 * Meeting types, free times and bookings, in plain code.
 *
 * Weekly hours are kept in the type's time zone (Asia/Dubai by default) as
 * {"1": [["09:00","17:00"]], ...} with 0 = Sunday; overrides by date ("2026-12-25": [] closes a day).
 * Times are stored in UTC. A start is free only if it is inside the hours, respects the notice and
 * the horizon, and the host has no confirmed booking overlapping it (with the type's buffers).
 * Booking takes a lock on the host and checks again inside the transaction; the unique slot key
 * stops two requests that land at the same moment.
 */
final class BookingService
{
    public const DEFAULT_WEEKLY = ['1' => [['09:00', '17:00']], '2' => [['09:00', '17:00']], '3' => [['09:00', '17:00']], '4' => [['09:00', '17:00']], '5' => [['09:00', '17:00']]];

    private const MAX_SLOTS = 400;

    public function __construct(private readonly Notifier $notifier) {}

    public function type(Workspace $ws, string $ref): BookingType
    {
        return BookingType::query()->where('workspace_id', $ws->id)->where(Str::isUuid($ref) ? 'uuid' : 'slug', $ref)->first()
            ?? throw new ToolRefusal('not_found', 'نوع الموعد غير موجود.');
    }

    public function booking(Workspace $ws, string $uuid): Booking
    {
        return Booking::query()->where('workspace_id', $ws->id)->where('uuid', $uuid)->first()
            ?? throw new ToolRefusal('not_found', 'الحجز غير موجود.');
    }

    public function saveType(Workspace $ws, array $data, ?BookingType $type = null): BookingType
    {
        $ws->authorize('bookings.write');
        $host = (int) ($data['host_id'] ?? $type?->host_id ?? $ws->user->id);
        if (! $ws->hasMember($host)) {
            throw new ToolRefusal('not_permitted', 'المضيف يجب أن يكون من أعضاء مساحة العمل.');
        }
        $tz = (string) ($data['timezone'] ?? $type?->timezone ?? 'Asia/Dubai');
        if (! in_array($tz, DateTimeZone::listIdentifiers(), true)) {
            throw new ToolRefusal('bad_input', 'المنطقة الزمنية غير معروفة.');
        }
        $weekly = array_key_exists('weekly', $data) ? $this->weekly($data['weekly']) : ($type?->weekly ?? self::DEFAULT_WEEKLY);
        $overrides = array_key_exists('overrides', $data) ? $this->overrides($data['overrides']) : $type?->overrides;
        $title = trim((string) ($data['title'] ?? $type?->title ?? ''));
        if ($title === '') {
            throw new ToolRefusal('bad_input', 'عنوان نوع الموعد مطلوب.');
        }
        $slug = $type?->slug ?? $this->slug($data['slug'] ?? $title);
        if (isset($data['slug']) && $type && $data['slug'] !== $type->slug) {
            $slug = $this->slug($data['slug']);
        }

        $values = [
            'host_id' => $host, 'slug' => $slug, 'title' => mb_substr($title, 0, 160),
            'description' => $data['description'] ?? $type?->description,
            'duration_minutes' => $this->between($data['duration_minutes'] ?? $type?->duration_minutes ?? 30, 5, 480),
            'buffer_before' => $this->between($data['buffer_before'] ?? $type?->buffer_before ?? 0, 0, 240),
            'buffer_after' => $this->between($data['buffer_after'] ?? $type?->buffer_after ?? 0, 0, 240),
            'min_notice_minutes' => $this->between($data['min_notice_minutes'] ?? $type?->min_notice_minutes ?? 120, 0, 60 * 24 * 30),
            'max_days_ahead' => $this->between($data['max_days_ahead'] ?? $type?->max_days_ahead ?? 60, 1, 365),
            'max_per_day' => isset($data['max_per_day']) ? $this->between($data['max_per_day'], 1, 50) : $type?->max_per_day,
            'timezone' => $tz, 'weekly' => $weekly, 'overrides' => $overrides,
            'location_type' => in_array($data['location_type'] ?? null, BookingType::LOCATIONS, true) ? $data['location_type'] : ($type?->location_type ?? 'online'),
            'location' => isset($data['location']) ? mb_substr((string) $data['location'], 0, 300) : $type?->location,
            'questions' => isset($data['questions']) ? array_values(array_slice(array_filter(array_map(fn ($q) => mb_substr(trim((string) $q), 0, 200), (array) $data['questions'])), 0, 5)) : $type?->questions,
            'email_guest' => (bool) ($data['email_guest'] ?? $type?->email_guest ?? false),
            'active' => (bool) ($data['active'] ?? $type?->active ?? true),
        ];
        if ($type) {
            $type->fill($values)->save();

            return $type;
        }

        return BookingType::query()->create($values + ['uuid' => (string) Str::uuid(), 'workspace_id' => $ws->id, 'created_by' => $ws->user->id]);
    }

    /**
     * Free start times between $from and $from + $days (dates in the type's time zone).
     *
     * @return list<array{start: string, end: string, local: string}>
     */
    public function slots(BookingType $type, ?string $from = null, int $days = 7, ?int $ignoreBooking = null): array
    {
        $tz = $type->timezone;
        $now = CarbonImmutable::now('UTC');
        $earliest = $now->addMinutes($type->min_notice_minutes);
        $horizon = $now->addDays($type->max_days_ahead)->endOfDay();
        $day = $from ? CarbonImmutable::createFromFormat('Y-m-d', $from, $tz)->startOfDay() : $now->setTimezone($tz)->startOfDay();
        $days = max(1, min(31, $days));
        $length = $type->duration_minutes;

        $windowEnd = $day->addDays($days)->utc();
        $busy = Booking::query()->where('host_id', $type->host_id)->where('status', 'confirmed')
            ->when($ignoreBooking, fn ($q) => $q->where('id', '!=', $ignoreBooking))
            ->where('starts_at', '<', $windowEnd->addDay()->format('Y-m-d H:i:s'))
            ->where('ends_at', '>', $day->utc()->subDay()->format('Y-m-d H:i:s'))
            ->get(['starts_at', 'ends_at', 'booking_type_id']);
        $perDay = [];
        foreach ($busy as $b) {
            if ($b->booking_type_id === $type->id) {
                $key = $b->starts_at->setTimezone($tz)->toDateString();
                $perDay[$key] = ($perDay[$key] ?? 0) + 1;
            }
        }

        $slots = [];
        for ($i = 0; $i < $days && count($slots) < self::MAX_SLOTS; $i++) {
            $date = $day->addDays($i);
            if ($type->max_per_day && ($perDay[$date->toDateString()] ?? 0) >= $type->max_per_day) {
                continue;
            }
            foreach ($this->hoursOn($type, $date) as [$open, $close]) {
                $cursor = $date->setTimeFromTimeString($open);
                $end = $date->setTimeFromTimeString($close);
                while ($cursor->addMinutes($length)->lte($end)) {
                    $start = $cursor->utc();
                    $finish = $start->addMinutes($length);
                    if ($start->gte($earliest) && $finish->lte($horizon) && ! $this->clashes($busy, $type, $start, $finish)) {
                        $slots[] = ['start' => $start->toIso8601ZuluString(), 'end' => $finish->toIso8601ZuluString(), 'local' => $cursor->format('Y-m-d H:i')];
                    }
                    $cursor = $cursor->addMinutes($length);
                }
            }
        }

        return $slots;
    }

    private function clashes($busy, BookingType $type, CarbonImmutable $start, CarbonImmutable $end): bool
    {
        // The gaps are kept on both sides: before and after the new meeting and the booked ones.
        $from = $start->subMinutes($type->buffer_before);
        $to = $end->addMinutes($type->buffer_after);
        foreach ($busy as $b) {
            if ($b->starts_at->subMinutes($type->buffer_before)->lt($to) && $b->ends_at->addMinutes($type->buffer_after)->gt($from)) {
                return true;
            }
        }

        return false;
    }

    /** @return list<array{0: string, 1: string}> opening ranges on a date */
    private function hoursOn(BookingType $type, CarbonImmutable $date): array
    {
        $overrides = $type->overrides ?? [];
        if (array_key_exists($date->toDateString(), $overrides)) {
            return $overrides[$date->toDateString()];
        }

        return $type->weekly[(string) $date->dayOfWeek] ?? [];
    }

    /**
     * Books a start time. Throws slot_taken when it is no longer free.
     *
     * @return array{booking: Booking, token: string}
     */
    public function book(BookingType $type, string $startIso, array $guest, string $source = 'public', ?int $by = null): array
    {
        if (! $type->active) {
            throw new ToolRefusal('not_found', 'هذا النوع من المواعيد غير متاح حالياً.');
        }
        $start = $this->parseStart($startIso);
        $name = trim((string) ($guest['name'] ?? ''));
        if ($name === '') {
            throw new ToolRefusal('bad_input', 'اسم الضيف مطلوب.');
        }
        $email = isset($guest['email']) && $guest['email'] !== '' ? (string) $guest['email'] : null;
        if ($email !== null && ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new ToolRefusal('bad_input', 'البريد الإلكتروني غير صالح.');
        }
        $token = Str::random(40);

        try {
            $booking = DB::transaction(function () use ($type, $start, $guest, $name, $email, $source, $by, $token) {
                User::query()->whereKey($type->host_id)->lockForUpdate()->first();
                $this->assertFree($type, $start);

                return Booking::query()->create([
                    'uuid' => (string) Str::uuid(), 'workspace_id' => $type->workspace_id, 'booking_type_id' => $type->id,
                    'host_id' => $type->host_id, 'starts_at' => $start, 'ends_at' => $start->addMinutes($type->duration_minutes),
                    'slot_key' => $type->host_id.':'.$start->format('YmdHi'), 'status' => 'confirmed',
                    'guest_name' => mb_substr($name, 0, 120), 'guest_email' => $email ? mb_substr($email, 0, 190) : null,
                    'guest_phone' => isset($guest['phone']) ? mb_substr(preg_replace('/[^0-9+ ]/', '', (string) $guest['phone']), 0, 40) : null,
                    'guest_timezone' => in_array($guest['timezone'] ?? null, DateTimeZone::listIdentifiers(), true) ? $guest['timezone'] : null,
                    'notes' => isset($guest['notes']) ? mb_substr((string) $guest['notes'], 0, 2000) : null,
                    'answers' => isset($guest['answers']) && is_array($guest['answers']) ? array_map(fn ($a) => mb_substr((string) $a, 0, 1000), array_slice($guest['answers'], 0, 5)) : null,
                    'manage_token_hash' => hash('sha256', $token), 'source' => $source, 'created_by' => $by,
                ]);
            });
        } catch (UniqueConstraintViolationException) {
            throw new ToolRefusal('slot_taken', 'حُجز هذا الموعد للتو. اختر وقتاً آخر.');
        }

        $this->announce($type, $booking, 'booking.created', 'حجز جديد: '.$booking->guest_name);

        return ['booking' => $booking, 'token' => $token];
    }

    public function cancel(Booking $booking, ?string $reason, string $by): Booking
    {
        if ($booking->status === 'cancelled') {
            return $booking;
        }
        $booking->fill(['status' => 'cancelled', 'slot_key' => null, 'cancelled_at' => now(), 'cancel_reason' => $reason ? mb_substr($reason, 0, 300) : null])->save();
        $type = BookingType::query()->find($booking->booking_type_id);
        $this->announce($type, $booking, 'booking.cancelled', ($by === 'guest' ? 'ألغى الضيف موعده: ' : 'أُلغي موعد: ').$booking->guest_name);

        return $booking;
    }

    public function reschedule(Booking $booking, string $startIso): Booking
    {
        if ($booking->status !== 'confirmed') {
            throw new ToolRefusal('bad_input', 'لا يمكن نقل حجز ملغى.');
        }
        $type = BookingType::query()->findOrFail($booking->booking_type_id);
        $start = $this->parseStart($startIso);

        try {
            DB::transaction(function () use ($type, $booking, $start) {
                User::query()->whereKey($type->host_id)->lockForUpdate()->first();
                $this->assertFree($type, $start, $booking->id);
                $booking->fill([
                    'previous_starts_at' => $booking->starts_at, 'starts_at' => $start, 'ends_at' => $start->addMinutes($type->duration_minutes),
                    'slot_key' => $type->host_id.':'.$start->format('YmdHi'), 'reschedules' => $booking->reschedules + 1,
                ])->save();
            });
        } catch (UniqueConstraintViolationException) {
            throw new ToolRefusal('slot_taken', 'حُجز هذا الموعد للتو. اختر وقتاً آخر.');
        }
        $this->announce($type, $booking, 'booking.rescheduled', 'نُقل موعد: '.$booking->guest_name);

        return $booking;
    }

    public function byToken(string $token): ?Booking
    {
        return preg_match('/^[A-Za-z0-9]{40}$/', $token)
            ? Booking::query()->where('manage_token_hash', hash('sha256', $token))->first()
            : null;
    }

    private function assertFree(BookingType $type, CarbonImmutable $start, ?int $ignore = null): void
    {
        $local = $start->setTimezone($type->timezone);
        foreach ($this->slots($type, $local->toDateString(), 1, $ignore) as $slot) {
            if ($slot['start'] === $start->toIso8601ZuluString()) {
                return;
            }
        }
        throw new ToolRefusal('slot_taken', 'هذا الوقت غير متاح. اختر وقتاً من الأوقات المعروضة.');
    }

    private function parseStart(string $iso): CarbonImmutable
    {
        try {
            return CarbonImmutable::parse($iso)->utc()->startOfMinute();
        } catch (Throwable) {
            throw new ToolRefusal('bad_input', 'وقت البدء غير صالح.');
        }
    }

    private function announce(?BookingType $type, Booking $booking, string $event, string $title): void
    {
        $ws = Workspace::ofId($booking->host_id);
        $when = $booking->starts_at->setTimezone($type?->timezone ?? 'Asia/Dubai')->format('Y-m-d H:i');
        $this->notifier->notify($booking->workspace_id, $booking->host_id, $event, $title, ($type?->title ?? '').' — '.$when, '/bookings?b='.$booking->uuid);
        if ($ws && $ws->id === (int) $booking->workspace_id) {
            WorkspaceEvents::fire($ws, $event, ['booking_id' => $booking->id]);
        }
        // An email to the guest only when the workspace turned it on for this meeting type.
        if ($type?->email_guest && $booking->guest_email) {
            try {
                [$status, $tone, $lead] = match ($event) {
                    'booking.created' => ['تم تأكيد الموعد', 'done', 'الوقت: '.$when.' ('.$type->timezone.')'],
                    'booking.rescheduled' => ['تم نقل الموعد', 'waiting', 'الوقت الجديد: '.$when.' ('.$type->timezone.')'],
                    default => ['أُلغي الموعد', 'failed', 'كان الموعد: '.$when.' ('.$type->timezone.')'],
                };
                Mail::to($booking->guest_email)->send(new NajemMail(
                    mailSubject: $status.' — '.$type->title,
                    heading: $type->title,
                    lead: $lead,
                    status: $status,
                    statusTone: $tone,
                    note: 'أرسل نجم هذه الرسالة نيابةً عن صاحب الموعد.',
                ));
            } catch (Throwable $e) {
                Log::warning('booking.email_failed', ['booking' => $booking->id, 'error' => class_basename($e)]);
            }
        }
    }

    private function weekly(mixed $weekly): array
    {
        $out = [];
        foreach ((array) $weekly as $day => $ranges) {
            if (! in_array((string) $day, ['0', '1', '2', '3', '4', '5', '6'], true)) {
                throw new ToolRefusal('bad_input', 'أيام الأسبوع تُكتب من 0 (الأحد) إلى 6 (السبت).');
            }
            $out[(string) $day] = $this->ranges($ranges);
        }

        return $out;
    }

    private function overrides(mixed $overrides): ?array
    {
        if ($overrides === null) {
            return null;
        }
        $out = [];
        foreach ((array) $overrides as $date => $ranges) {
            if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $date)) {
                throw new ToolRefusal('bad_input', 'تاريخ الاستثناء يُكتب بصيغة YYYY-MM-DD.');
            }
            $out[$date] = $this->ranges($ranges);
        }

        return $out;
    }

    private function ranges(mixed $ranges): array
    {
        $out = [];
        foreach ((array) $ranges as $range) {
            [$open, $close] = array_values((array) $range) + [null, null];
            if (! preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', (string) $open) || ! preg_match('/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/', (string) $close) || $close <= $open) {
                throw new ToolRefusal('bad_input', 'ساعات العمل تُكتب مثل 09:00 إلى 17:00.');
            }
            $out[] = [$open, $close === '24:00' ? '23:59' : $close];
        }
        usort($out, fn ($a, $b) => strcmp($a[0], $b[0]));

        return $out;
    }

    private function slug(string $text): string
    {
        $base = Str::slug($text) ?: 'meeting';
        $base = mb_substr($base, 0, 60);
        $slug = $base;
        while (BookingType::query()->where('slug', $slug)->exists()) {
            $slug = $base.'-'.Str::lower(Str::random(5));
        }

        return $slug;
    }

    private function between(mixed $value, int $min, int $max): int
    {
        return max($min, min($max, (int) $value));
    }
}

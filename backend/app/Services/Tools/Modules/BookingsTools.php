<?php

namespace App\Services\Tools\Modules;

use App\Models\Booking;
use App\Models\BookingType;
use App\Services\Bookings\BookingService;
use App\Services\Tools\Registry\ToolContext;
use App\Services\Tools\Registry\ToolModule;
use App\Services\Tools\Registry\ToolSpec;

/** Bookings for the scheduling agent: meeting types, free times, booking, moving, cancelling. Plain code. */
final class BookingsTools implements ToolModule
{
    public function __construct(private readonly BookingService $bookings) {}

    public function tools(): array
    {
        $str = fn (string $d) => ['type' => 'string', 'description' => $d];

        return [
            new ToolSpec(
                'booking_types_list', 'أنواع المواعيد', 'Meeting types',
                'Lists the workspace meeting types (id, title, length, time zone, public page path).',
                ['type' => 'object', 'properties' => new \stdClass],
                ['types' => 'list of {type_id, title, duration_minutes, timezone, public_path, active}'],
                'bookings.read', 'code', 'code', ['scheduling', 'meetings'], 60,
                fn (ToolContext $ctx) => ['types' => BookingType::query()->where('workspace_id', $ctx->workspace->id)->get()->map(fn (BookingType $t) => [
                    'type_id' => $t->uuid, 'title' => $t->title, 'duration_minutes' => $t->duration_minutes, 'timezone' => $t->timezone, 'public_path' => '/book/'.$t->slug, 'active' => $t->active,
                ])->all()],
            ),
            new ToolSpec(
                'booking_free_times', 'الأوقات المتاحة', 'Free times',
                'Free start times of a meeting type from a date (YYYY-MM-DD in the type\'s time zone) for a number of days. Times are computed from the weekly hours and existing bookings.',
                ['type' => 'object', 'properties' => ['type_id' => $str('Meeting type id'), 'from' => $str('First date, YYYY-MM-DD'), 'days' => ['type' => 'integer', 'description' => '1-14, default 3']], 'required' => ['type_id']],
                ['slots' => 'list of {start (UTC ISO), local (type time zone)}'],
                'bookings.read', 'code', 'code', ['scheduling', 'meetings'], 60,
                function (ToolContext $ctx, array $in) {
                    $type = $this->bookings->type($ctx->workspace, (string) ($in['type_id'] ?? ''));
                    $slots = $this->bookings->slots($type, $in['from'] ?? null, max(1, min(14, (int) ($in['days'] ?? 3))));

                    return ['timezone' => $type->timezone, 'slots' => array_map(fn ($s) => ['start' => $s['start'], 'local' => $s['local']], array_slice($slots, 0, 40))];
                },
            ),
            new ToolSpec(
                'booking_create', 'حجز موعد', 'Book a meeting',
                'Books a free start time for a guest the user named. Only when the user asked to book; the time must come from booking_free_times.',
                ['type' => 'object', 'properties' => [
                    'type_id' => $str('Meeting type id'), 'start' => $str('Start time from booking_free_times (UTC ISO)'),
                    'name' => $str('Guest name'), 'email' => $str('Guest email, if given'), 'phone' => $str('Guest phone, if given'), 'notes' => $str('Notes'),
                ], 'required' => ['type_id', 'start', 'name']],
                ['booking_id' => 'id', 'local' => 'time in the type\'s zone'],
                'bookings.write', 'code', 'code', ['scheduling'], 10,
                function (ToolContext $ctx, array $in) {
                    $type = $this->bookings->type($ctx->workspace, (string) ($in['type_id'] ?? ''));
                    $made = $this->bookings->book($type, (string) ($in['start'] ?? ''), $in, $ctx->source === 'automation' ? 'automation' : 'agent', $ctx->userId());

                    return ['booking_id' => $made['booking']->uuid, 'local' => $made['booking']->starts_at->setTimezone($type->timezone)->format('Y-m-d H:i'), 'timezone' => $type->timezone];
                },
                writes: true,
            ),
            new ToolSpec(
                'bookings_list', 'المواعيد القادمة', 'Upcoming bookings',
                'Lists confirmed bookings in the next days (default 7).',
                ['type' => 'object', 'properties' => ['days' => ['type' => 'integer', 'description' => '1-60']]],
                ['bookings' => 'list of {booking_id, title, guest, local, timezone}'],
                'bookings.read', 'code', 'code', ['scheduling', 'meetings', 'projects'], 60,
                function (ToolContext $ctx, array $in) {
                    $rows = Booking::query()->where('workspace_id', $ctx->workspace->id)->where('status', 'confirmed')
                        ->whereBetween('starts_at', [now()->utc()->format('Y-m-d H:i:s'), now()->utc()->addDays(max(1, min(60, (int) ($in['days'] ?? 7))))->format('Y-m-d H:i:s')])
                        ->orderBy('starts_at')->limit(50)->get();
                    $types = BookingType::query()->whereIn('id', $rows->pluck('booking_type_id'))->get()->keyBy('id');

                    return ['bookings' => $rows->map(fn (Booking $b) => [
                        'booking_id' => $b->uuid, 'title' => $types[$b->booking_type_id]->title ?? null, 'guest' => $b->guest_name,
                        'local' => $b->starts_at->setTimezone($types[$b->booking_type_id]->timezone ?? 'Asia/Dubai')->format('Y-m-d H:i'),
                        'timezone' => $types[$b->booking_type_id]->timezone ?? 'Asia/Dubai',
                    ])->all()];
                },
            ),
            new ToolSpec(
                'booking_change', 'نقل أو إلغاء موعد', 'Reschedule or cancel a booking',
                'Moves a booking to another free start time, or cancels it. Only when the user asked.',
                ['type' => 'object', 'properties' => [
                    'booking_id' => $str('Booking id'), 'action' => ['type' => 'string', 'enum' => ['reschedule', 'cancel']],
                    'start' => $str('New start time from booking_free_times, for reschedule'), 'reason' => $str('Reason, for cancel'),
                ], 'required' => ['booking_id', 'action']],
                ['booking_id' => 'id', 'status' => 'confirmed or cancelled'],
                'bookings.write', 'code', 'code', ['scheduling'], 10,
                function (ToolContext $ctx, array $in) {
                    $booking = $this->bookings->booking($ctx->workspace, (string) ($in['booking_id'] ?? ''));
                    $booking = ($in['action'] ?? '') === 'cancel'
                        ? $this->bookings->cancel($booking, $in['reason'] ?? null, 'host')
                        : $this->bookings->reschedule($booking, (string) ($in['start'] ?? ''));

                    return ['booking_id' => $booking->uuid, 'status' => $booking->status, 'start' => $booking->starts_at->toIso8601ZuluString()];
                },
                writes: true,
            ),
        ];
    }
}

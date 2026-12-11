<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Concerns\GuardsTools;
use App\Http\Controllers\Api\V1\Concerns\WorkspaceActor;
use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\BookingType;
use App\Models\User;
use App\Services\Bookings\BookingService;
use App\Services\Workspace\Links;
use App\Services\Workspace\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Bookings: the workspace's meeting types and calendar (signed in), and the public booking page
 * with the guest's own link to cancel or reschedule (no Najem account; the BFF passes no user).
 */
class BookingsController extends Controller
{
    use GuardsTools;
    use WorkspaceActor;

    public function __construct(private readonly BookingService $bookings) {}

    public function types(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.read');
        $types = BookingType::query()->where('workspace_id', $ws->id)->orderBy('title')->get();

        return response()->json(['types' => $types->map(fn (BookingType $t) => $this->typeRow($t))->values(), 'members' => User::query()->whereIn('id', $ws->memberIds)->get(['id', 'name'])]);
    }

    public function storeType(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.write');

        return $this->guard(fn () => response()->json($this->typeRow($this->bookings->saveType($ws, $this->typeInput($request))), 201));
    }

    public function updateType(Request $request, string $type): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.write');

        return $this->guard(fn () => response()->json($this->typeRow($this->bookings->saveType($ws, $this->typeInput($request), $this->bookings->type($ws, $type)))));
    }

    public function destroyType(Request $request, string $type): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.write');

        return $this->guard(function () use ($ws, $type) {
            $found = $this->bookings->type($ws, $type);
            // Types with bookings are switched off, so past bookings keep their type.
            Booking::query()->where('booking_type_id', $found->id)->exists() ? $found->update(['active' => false]) : $found->delete();

            return response()->json(['deleted' => true]);
        });
    }

    /** The calendar: bookings in a range (default: the next 30 days). */
    public function index(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.read');
        $range = $request->validate(['from' => ['nullable', 'date'], 'to' => ['nullable', 'date'], 'status' => ['nullable', 'in:confirmed,cancelled,all']]);
        $from = isset($range['from']) ? now()->parse($range['from'])->utc() : now()->utc()->startOfDay();
        $to = isset($range['to']) ? now()->parse($range['to'])->utc() : $from->copy()->addDays(30);
        $rows = Booking::query()->where('workspace_id', $ws->id)
            ->when(($range['status'] ?? 'confirmed') !== 'all', fn ($q) => $q->where('status', $range['status'] ?? 'confirmed'))
            ->whereBetween('starts_at', [$from->format('Y-m-d H:i:s'), $to->format('Y-m-d H:i:s')])
            ->orderBy('starts_at')->limit(500)->get();
        $types = BookingType::query()->whereIn('id', $rows->pluck('booking_type_id')->unique())->get()->keyBy('id');

        return response()->json(['bookings' => $rows->map(fn (Booking $b) => $this->bookingRow($b, $types[$b->booking_type_id] ?? null))->values()]);
    }

    public function show(Request $request, string $booking): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.read');

        return $this->guard(function () use ($ws, $booking) {
            $found = $this->bookings->booking($ws, $booking);

            return response()->json($this->bookingRow($found, BookingType::query()->find($found->booking_type_id)) + ['links' => Links::described($ws, 'booking', $found->id)]);
        });
    }

    public function slots(Request $request, string $type): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.read');
        $q = $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'days' => ['nullable', 'integer', 'min:1', 'max:31']]);

        return $this->guard(fn () => response()->json(['slots' => $this->bookings->slots($this->bookings->type($ws, $type), $q['from'] ?? null, (int) ($q['days'] ?? 7))]));
    }

    /** A booking made by a workspace member for a guest (from the calendar or by an agent). */
    public function store(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.write');
        $data = $request->validate($this->guestRules() + ['type' => ['required', 'string'], 'start' => ['required', 'string']]);

        return $this->guard(function () use ($ws, $data) {
            $made = $this->bookings->book($this->bookings->type($ws, $data['type']), $data['start'], $data, 'screen', $ws->user->id);

            return response()->json($this->bookingRow($made['booking'], BookingType::query()->find($made['booking']->booking_type_id)) + ['manage_token' => $made['token']], 201);
        });
    }

    public function cancel(Request $request, string $booking): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.write');
        $reason = $request->validate(['reason' => ['nullable', 'string', 'max:300']])['reason'] ?? null;

        return $this->guard(fn () => response()->json($this->bookingRow($this->bookings->cancel($this->bookings->booking($ws, $booking), $reason, 'host'), null)));
    }

    public function reschedule(Request $request, string $booking): JsonResponse
    {
        $ws = $this->workspace($request, 'bookings.write');
        $start = $request->validate(['start' => ['required', 'string']])['start'];

        return $this->guard(fn () => response()->json($this->bookingRow($this->bookings->reschedule($this->bookings->booking($ws, $booking), $start), null)));
    }

    // ---- Public page (no account) ----

    public function publicType(Request $request, string $slug): JsonResponse
    {
        $type = BookingType::query()->where('slug', $slug)->where('active', true)->first();
        if ($type === null) {
            return response()->json(['message' => 'صفحة الحجز غير موجودة.'], 404);
        }
        $q = $request->validate(['from' => ['nullable', 'date_format:Y-m-d'], 'days' => ['nullable', 'integer', 'min:1', 'max:31']]);

        return response()->json([
            'type' => $this->publicTypeRow($type),
            'slots' => $this->bookings->slots($type, $q['from'] ?? null, (int) ($q['days'] ?? 7)),
        ]);
    }

    public function publicBook(Request $request, string $slug): JsonResponse
    {
        $type = BookingType::query()->where('slug', $slug)->where('active', true)->first();
        if ($type === null) {
            return response()->json(['message' => 'صفحة الحجز غير موجودة.'], 404);
        }
        $data = $request->validate($this->guestRules() + ['start' => ['required', 'string'], 'email' => ['required', 'email', 'max:190']]);

        return $this->guard(function () use ($type, $data) {
            $made = $this->bookings->book($type, $data['start'], $data, 'public');

            return response()->json($this->guestView($made['booking'], $type) + ['manage_token' => $made['token']], 201);
        });
    }

    public function guestShow(string $token): JsonResponse
    {
        $booking = $this->bookings->byToken($token);
        if ($booking === null) {
            return response()->json(['message' => 'الرابط غير صالح.'], 404);
        }
        $type = BookingType::query()->find($booking->booking_type_id);

        return response()->json($this->guestView($booking, $type) + [
            'slots' => $booking->status === 'confirmed' && $type ? $this->bookings->slots($type, null, 14, $booking->id) : [],
        ]);
    }

    public function guestCancel(Request $request, string $token): JsonResponse
    {
        $booking = $this->bookings->byToken($token);
        if ($booking === null) {
            return response()->json(['message' => 'الرابط غير صالح.'], 404);
        }
        $reason = $request->validate(['reason' => ['nullable', 'string', 'max:300']])['reason'] ?? null;

        return $this->guard(fn () => response()->json($this->guestView($this->bookings->cancel($booking, $reason, 'guest'), BookingType::query()->find($booking->booking_type_id))));
    }

    public function guestReschedule(Request $request, string $token): JsonResponse
    {
        $booking = $this->bookings->byToken($token);
        if ($booking === null) {
            return response()->json(['message' => 'الرابط غير صالح.'], 404);
        }
        $start = $request->validate(['start' => ['required', 'string']])['start'];

        return $this->guard(fn () => response()->json($this->guestView($this->bookings->reschedule($booking, $start), BookingType::query()->find($booking->booking_type_id))));
    }

    private function guestRules(): array
    {
        return [
            'name' => ['required', 'string', 'max:120'], 'email' => ['nullable', 'email', 'max:190'],
            'phone' => ['nullable', 'string', 'max:40'], 'timezone' => ['nullable', 'string', 'max:64'],
            'notes' => ['nullable', 'string', 'max:2000'], 'answers' => ['nullable', 'array', 'max:5'],
        ];
    }

    private function typeInput(Request $request): array
    {
        return $request->validate([
            'title' => ['sometimes', 'string', 'max:160'], 'description' => ['sometimes', 'nullable', 'string', 'max:3000'],
            'slug' => ['sometimes', 'string', 'max:60', 'regex:/^[a-z0-9-]+$/'], 'host_id' => ['sometimes', 'integer'],
            'duration_minutes' => ['sometimes', 'integer'], 'buffer_before' => ['sometimes', 'integer'], 'buffer_after' => ['sometimes', 'integer'],
            'min_notice_minutes' => ['sometimes', 'integer'], 'max_days_ahead' => ['sometimes', 'integer'], 'max_per_day' => ['sometimes', 'nullable', 'integer'],
            'timezone' => ['sometimes', 'string'], 'weekly' => ['sometimes', 'array'], 'overrides' => ['sometimes', 'nullable', 'array'],
            'location_type' => ['sometimes', 'string'], 'location' => ['sometimes', 'nullable', 'string', 'max:300'],
            'questions' => ['sometimes', 'nullable', 'array', 'max:5'], 'email_guest' => ['sometimes', 'boolean'], 'active' => ['sometimes', 'boolean'],
        ]);
    }

    private function typeRow(BookingType $t): array
    {
        return $t->only(['uuid', 'slug', 'title', 'description', 'host_id', 'duration_minutes', 'buffer_before', 'buffer_after', 'min_notice_minutes', 'max_days_ahead', 'max_per_day', 'timezone', 'weekly', 'overrides', 'location_type', 'location', 'questions', 'email_guest', 'active']) + ['public_path' => '/book/'.$t->slug];
    }

    private function publicTypeRow(BookingType $t): array
    {
        return $t->only(['slug', 'title', 'description', 'duration_minutes', 'timezone', 'location_type', 'questions'])
            + ['host' => User::query()->whereKey($t->host_id)->value('name')];
    }

    private function bookingRow(Booking $b, ?BookingType $t): array
    {
        $tz = $t?->timezone ?? 'Asia/Dubai';

        return [
            'id' => $b->uuid, 'status' => $b->status, 'type' => $t ? ['id' => $t->uuid, 'title' => $t->title] : null, 'host_id' => $b->host_id,
            'start' => $b->starts_at->toIso8601ZuluString(), 'end' => $b->ends_at->toIso8601ZuluString(),
            'local' => $b->starts_at->setTimezone($tz)->format('Y-m-d H:i'), 'timezone' => $tz,
            'guest' => ['name' => $b->guest_name, 'email' => $b->guest_email, 'phone' => $b->guest_phone, 'timezone' => $b->guest_timezone],
            'notes' => $b->notes, 'answers' => $b->answers, 'source' => $b->source,
            'previous_start' => $b->previous_starts_at?->toIso8601ZuluString(), 'cancel_reason' => $b->cancel_reason,
        ];
    }

    private function guestView(Booking $b, ?BookingType $t): array
    {
        return [
            'status' => $b->status, 'title' => $t?->title, 'host' => User::query()->whereKey($b->host_id)->value('name'),
            'start' => $b->starts_at->toIso8601ZuluString(), 'end' => $b->ends_at->toIso8601ZuluString(),
            'timezone' => $t?->timezone ?? 'Asia/Dubai', 'location_type' => $t?->location_type,
            // The meeting place is shown to the guest who holds the booking, not on the public page.
            'location' => $b->status === 'confirmed' ? $t?->location : null,
            'guest_name' => $b->guest_name,
        ];
    }
}

<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\PlanLimits;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The users a plan covers. The plan's holder adds the others by email, up to the number of
 * users the plan includes. Being added is an invitation: the person works under the holder's
 * plan, and shares its memory files, only after accepting it from their own account.
 * The BFF sends the signed-in account's id.
 */
class TeamController extends Controller
{
    public function __construct(private readonly PlanLimits $limits) {}

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->team($this->user($request)));
    }

    public function store(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $data = $request->validate(['email' => ['required', 'email:rfc', 'max:190']], ['email.*' => 'اكتب بريداً إلكترونياً صحيحاً.']);
        $email = Str::lower(trim($data['email']));

        if ($email === Str::lower($user->email)) {
            return response()->json(['message' => 'هذا بريد حسابك، وأنت محسوب ضمن مستخدمي الباقة.'], 422);
        }
        if ($this->limits->teamHolder($user)) {
            return response()->json(['message' => 'حسابك يعمل ضمن باقة فريق آخر، فلا يمكنه إضافة مستخدمين.'], 403);
        }

        $seats = $this->limits->ownSeats($user);
        if ($seats <= 1) {
            return response()->json(['message' => 'باقتك تشمل مستخدماً واحداً. باقة الأعمال تشمل 5 مستخدمين، والمؤسسات 20.', 'limit' => 'seats'], 403);
        }
        if (1 + $this->rows($user)->count() >= $seats) {
            return response()->json(['message' => "بلغت عدد المستخدمين في باقتك ($seats). احذف مستخدماً أو اختر باقة أعلى.", 'limit' => 'seats'], 403);
        }
        if (DB::table(PlanLimits::TEAM_TABLE)->where('email', $email)->exists()) {
            return response()->json(['message' => 'هذا البريد مضاف إلى فريق من قبل.'], 422);
        }

        DB::table(PlanLimits::TEAM_TABLE)->insert(['owner_id' => $user->id, 'email' => $email, 'created_at' => now(), 'updated_at' => now()]);

        return response()->json($this->team($user), 201);
    }

    /**
     * The holder gives a member the payroll task, or takes it back. Payroll is otherwise the
     * holder's alone; a member with the task works on the holder's payroll.
     */
    public function update(Request $request, int $member): JsonResponse
    {
        $user = $this->user($request);
        $data = $request->validate(['payroll' => ['required', 'boolean']]);
        if ($this->rows($user)->where('id', $member)->doesntExist()) {
            return response()->json(['message' => 'المستخدم غير موجود في فريقك.'], 404);
        }
        $this->rows($user)->where('id', $member)->update(['payroll' => (bool) $data['payroll'], 'updated_at' => now()]);

        return response()->json($this->team($user));
    }

    /** The holder removes a member. */
    public function destroy(Request $request, int $member): JsonResponse
    {
        $user = $this->user($request);
        if ($this->rows($user)->where('id', $member)->delete() === 0) {
            return response()->json(['message' => 'المستخدم غير موجود في فريقك.'], 404);
        }

        return response()->json($this->team($user));
    }

    /**
     * The invited account accepts: from now on it works under the holder's plan, and the files
     * it uploads are the team's, which the holder can read.
     */
    public function accept(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $updated = DB::table(PlanLimits::TEAM_TABLE)->where('email', Str::lower($user->email))->whereNull('accepted_at')
            ->update(['accepted_at' => now(), 'updated_at' => now()]);
        if ($updated === 0 && ! DB::table(PlanLimits::TEAM_TABLE)->where('email', Str::lower($user->email))->exists()) {
            return response()->json(['message' => 'لا توجد دعوة لحسابك.'], 404);
        }

        return response()->json($this->team($user));
    }

    /** A member leaves the team they were added to, or turns the invitation down. */
    public function leave(Request $request): JsonResponse
    {
        $user = $this->user($request);
        DB::table(PlanLimits::TEAM_TABLE)->where('email', Str::lower($user->email))->delete();

        return response()->json($this->team($user));
    }

    private function team(User $user): array
    {
        $seats = $this->limits->ownSeats($user);
        $rows = $this->rows($user)->orderBy('id')->get();
        $names = $rows->isEmpty() ? collect() : User::query()->whereIn(DB::raw('lower(email)'), $rows->pluck('email')->all())->get(['name', 'email'])
            ->mapWithKeys(fn (User $member) => [Str::lower($member->email) => $member->name]);
        $membership = DB::table(PlanLimits::TEAM_TABLE)->where('email', Str::lower($user->email))->first();
        $owner = $membership ? User::query()->find($membership->owner_id) : null;

        return [
            'seats' => ['used' => 1 + $rows->count(), 'limit' => $seats],
            'members' => $rows->values()->map(fn (object $row, int $index) => [
                'id' => $row->id,
                'email' => $row->email,
                'name' => $names[$row->email] ?? null,
                'joined' => isset($names[$row->email]),
                'accepted' => $row->accepted_at !== null,
                // Members beyond the seats the plan covers now are kept but not covered.
                'covered' => $index < $seats - 1,
                // Payroll is the holder's; this member may see it only when given the task.
                'payroll' => (bool) ($row->payroll ?? false),
            ]),
            'member_of' => $owner ? [
                'name' => $owner->name,
                'accepted' => $membership->accepted_at !== null,
                'covered' => $this->limits->teamHolder($user) !== null,
            ] : null,
        ];
    }

    private function rows(User $user): \Illuminate\Database\Query\Builder
    {
        return DB::table(PlanLimits::TEAM_TABLE)->where('owner_id', $user->id);
    }

    private function user(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail($data['user_id']);
    }
}

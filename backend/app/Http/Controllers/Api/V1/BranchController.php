<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\BusinessBranch;
use App\Models\DailyClosing;
use App\Models\User;
use App\Services\DailyClosings;
use App\Services\PlanLimits;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * The account's branches and their cashiers. Only the plan holder changes them; a cashier is an
 * accepted member of the holder's team. Removing a branch archives it: its past closings stay in
 * the totals and on the page, and its cashiers are released. The BFF sends the session's account id.
 */
class BranchController extends Controller
{
    private const MAX_BRANCHES = 50;

    public function __construct(private readonly DailyClosings $closings, private readonly PlanLimits $limits) {}

    public function index(Request $request): JsonResponse
    {
        return response()->json($this->state($this->person($request)));
    }

    public function store(Request $request): JsonResponse
    {
        $holder = $this->holder($request);
        $data = $request->validate(['name' => ['required', 'string', 'max:80']], ['name.*' => 'اكتب اسم الفرع (80 حرفاً على الأكثر).']);
        $name = trim(preg_replace('/\s+/u', ' ', $data['name']) ?? '');
        if ($name === '') {
            return response()->json(['message' => 'اكتب اسم الفرع.'], 422);
        }
        $active = BusinessBranch::query()->where('account_id', $holder->id)->whereNull('archived_at');
        if ((clone $active)->count() >= self::MAX_BRANCHES) {
            return response()->json(['message' => 'بلغت الحد الأعلى للفروع ('.self::MAX_BRANCHES.').'], 422);
        }
        if ((clone $active)->whereRaw('lower(name) = ?', [mb_strtolower($name)])->exists()) {
            return response()->json(['message' => 'يوجد فرع بهذا الاسم.'], 422);
        }
        BusinessBranch::query()->create(['account_id' => $holder->id, 'name' => $name]);

        return response()->json($this->state($holder), 201);
    }

    /** Renames a branch and/or sets its cashiers (the full list of member ids). */
    public function update(Request $request, int $branch): JsonResponse
    {
        $holder = $this->holder($request);
        $row = $this->branch($holder, $branch);
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:80'],
            'cashier_ids' => ['sometimes', 'array', 'max:50'],
            'cashier_ids.*' => ['integer', 'min:1'],
        ]);
        if (isset($data['name'])) {
            $name = trim(preg_replace('/\s+/u', ' ', $data['name']) ?? '');
            if ($name === '') {
                return response()->json(['message' => 'اكتب اسم الفرع.'], 422);
            }
            if (BusinessBranch::query()->where('account_id', $holder->id)->whereNull('archived_at')->whereKeyNot($row->id)
                ->whereRaw('lower(name) = ?', [mb_strtolower($name)])->exists()) {
                return response()->json(['message' => 'يوجد فرع بهذا الاسم.'], 422);
            }
            $row->update(['name' => $name]);
        }
        if (array_key_exists('cashier_ids', $data)) {
            $members = $this->memberIds($holder);
            $ids = array_values(array_unique(array_map('intval', $data['cashier_ids'])));
            // Only current team members can be cashiers. Anyone else in the list (someone who has left
            // the team since the page was opened) is dropped, so the branch stays editable.
            $ids = array_values(array_intersect($ids, $members));
            $row->cashiers()->sync($ids);
        }

        return response()->json($this->state($holder));
    }

    /** Archives a branch: its closings are kept, its cashiers released. */
    public function destroy(Request $request, int $branch): JsonResponse
    {
        $holder = $this->holder($request);
        $row = $this->branch($holder, $branch);
        $row->cashiers()->detach();
        $row->update(['archived_at' => now()]);

        return response()->json($this->state($holder));
    }

    private function person(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail((int) $data['user_id']);
    }

    private function holder(Request $request): User
    {
        $user = $this->person($request);
        abort_unless($this->closings->isHolder($user), 403, 'صاحب الحساب وحده يضيف الفروع ويعيّن الكاشير.');

        return $user;
    }

    private function branch(User $holder, int $id): BusinessBranch
    {
        return BusinessBranch::query()->whereKey($id)->where('account_id', $holder->id)->whereNull('archived_at')->firstOrFail();
    }

    /** @return list<int> accepted team members of the holder */
    private function memberIds(User $holder): array
    {
        return array_values(array_filter($this->limits->accountIds($holder), fn (int $id) => $id !== $holder->id));
    }

    /** @return array<string, mixed> */
    private function state(User $user): array
    {
        $holder = $this->closings->isHolder($user);
        $account = $this->closings->accountOf($user);
        $branches = $holder ? $this->closings->branches($user) : $this->closings->branchesFor($user);
        $members = $holder ? $this->memberIds($user) : [];
        if ($holder) {
            // A cashier who has left the team (removed, or left) is released from the branch, so a
            // rejoin does not bring the role back unasked and the page never lists a non-member.
            $former = DB::table('branch_cashiers')->whereIn('branch_id', $branches->pluck('id'))
                ->when($members !== [], fn ($q) => $q->whereNotIn('user_id', $members))->pluck('id');
            if ($former->isNotEmpty()) {
                DB::table('branch_cashiers')->whereIn('id', $former)->delete();
            }
        }
        $branches->load('cashiers:id');
        $days = DailyClosing::query()->where('account_id', $account)->where('branch_id', '>', 0)
            ->selectRaw('branch_id, COUNT(*) as n')->groupBy('branch_id')->pluck('n', 'branch_id');

        return [
            'is_holder' => $holder,
            'branches' => $branches->map(fn (BusinessBranch $b) => [
                'id' => $b->id,
                'name' => $b->name,
                'cashier_ids' => $holder ? $b->cashiers->pluck('id')->map(fn ($id) => (int) $id)->intersect($members)->values()->all() : [],
                'closings' => (int) ($days[$b->id] ?? 0),
            ])->values()->all(),
            'members' => $holder
                ? User::query()->whereIn('id', $members)->orderBy('name')->get(['id', 'name', 'email'])
                    ->map(fn (User $m) => ['id' => $m->id, 'name' => $m->name, 'email' => $m->email])->all()
                : [],
        ];
    }
}

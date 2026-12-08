<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AutomationWorkflow;
use App\Models\NajemPlan;
use App\Models\User;
use App\Services\Payments\ZiinaService;
use App\Services\PlanLimits;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * An account's own settings (contact channels, organisation memory link, plan) and the
 * administrator's control of plans and of who has paid for which. The BFF sends the signed-in
 * account's id on the account routes and checks the admin session before the admin ones.
 */
class AccountController extends Controller
{
    /** The public list of plans on sale. */
    public function plans(): JsonResponse
    {
        return response()->json(['plans' => NajemPlan::query()->where('active', true)->orderBy('sort')->get()->map($this->planRow(...))]);
    }

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->account($this->user($request)));
    }

    public function update(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $data = $request->validate([
            'phone' => ['present', 'nullable', 'string', 'regex:/^\+?[0-9]{8,15}$/'],
            'telegram' => ['present', 'nullable', 'string', 'regex:/^@?[A-Za-z][A-Za-z0-9_]{4,31}$/'],
            'contact_email' => ['present', 'nullable', 'email:rfc', 'max:190'],
            'memory_url' => ['present', 'nullable', 'url:https', 'max:500'],
        ], [
            'phone.regex' => 'اكتب رقم الهاتف بالصيغة الدولية، مثل ‎+971501234567.',
            'telegram.regex' => 'اكتب اسم المستخدم في تيليجرام، مثل ‎@najem_ai.',
            'contact_email.email' => 'اكتب بريداً إلكترونياً صحيحاً.',
            'memory_url.url' => 'اكتب رابطاً يبدأ بـ https://.',
        ]);

        $user->forceFill([
            'najem_phone' => $data['phone'] ?: null,
            'najem_telegram' => $data['telegram'] ? '@'.ltrim($data['telegram'], '@') : null,
            'najem_contact_email' => $data['contact_email'] ? Str::lower($data['contact_email']) : null,
            'najem_memory_url' => $data['memory_url'] ?: null,
        ])->save();

        return response()->json($this->account($user));
    }

    /** The account asks for a plan; an administrator turns it on once payment arrives. */
    public function requestPlan(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $data = $request->validate(['plan_id' => ['present', 'nullable', 'integer']]);
        $plan = $data['plan_id'] === null ? null : NajemPlan::query()->where('active', true)->findOrFail($data['plan_id']);
        $user->forceFill(['najem_plan_request' => $plan?->id])->save();

        return response()->json($this->account($user));
    }

    /**
     * Deletes the account and what belongs to it alone: its saved workflows and its row.
     * The account's email must be typed again. Organisation records (settings, files,
     * purchase invoices) are the organisation's and stay.
     */
    public function destroy(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $data = $request->validate(['confirm_email' => ['required', 'string', 'max:190']]);
        if (Str::lower(trim($data['confirm_email'])) !== Str::lower($user->email)) {
            return response()->json(['message' => 'البريد المكتوب لا يطابق بريد الحساب.'], 422);
        }
        if ($user->role === 'admin' && AuthController::isAdminEmail($user->email)) {
            return response()->json(['message' => 'حساب المسؤول لا يُحذف من هنا، حتى لا تبقى اللوحة بلا مسؤول.'], 422);
        }

        try {
            DB::transaction(function () use ($user) {
                AutomationWorkflow::query()->where('user_id', $user->id)->delete();
                // The team it holds, and its own place in someone else's.
                DB::table(PlanLimits::TEAM_TABLE)->where('owner_id', $user->id)->orWhere('email', Str::lower($user->email))->delete();
                MemoryController::purge($user->id);
                $user->delete();
            });
        } catch (\Throwable $failure) {
            report($failure);

            return response()->json(['message' => 'تعذر حذف الحساب الآن. راسلنا على admin@najemai.ae لنحذفه لك.'], 409);
        }

        return response()->json(['deleted' => true]);
    }

    public function adminPlans(): JsonResponse
    {
        return response()->json(['plans' => NajemPlan::query()->orderBy('sort')->get()->map($this->planRow(...))]);
    }

    public function adminUpdatePlan(Request $request, int $plan): JsonResponse
    {
        $data = $request->validate([
            'price_aed' => ['sometimes', 'integer', 'min:200', 'max:1000000'],
            'active' => ['sometimes', 'boolean'],
        ], ['price_aed.min' => 'أقل سعر للباقة 200 درهم.']);
        $record = NajemPlan::query()->findOrFail($plan);
        $record->update($data);

        return response()->json($this->planRow($record));
    }

    public function adminAccounts(Request $request): JsonResponse
    {
        $request->validate(['page' => ['sometimes', 'integer', 'min:1']]);
        // Accounts waiting for a plan come first.
        $page = User::query()->orderByRaw('najem_plan_request is null')->latest('id')->paginate(20);
        $names = NajemPlan::query()->pluck('name_ar', 'id');

        return response()->json([
            'data' => collect($page->items())->map(fn (User $user) => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'plan_id' => $user->najem_plan_id,
                'plan_name' => $names[$user->najem_plan_id] ?? null,
                'paid_until' => $this->date($user->najem_plan_until),
                'requested_plan_id' => $user->najem_plan_request,
                'requested_plan_name' => $names[$user->najem_plan_request] ?? null,
            ]),
            'page' => $page->currentPage(),
            'last_page' => $page->lastPage(),
            'total' => $page->total(),
        ]);
    }

    /** Records a payment: the plan and the day it is paid until. A null plan ends it. */
    public function adminSetPlan(Request $request, int $user): JsonResponse
    {
        $data = $request->validate([
            'plan_id' => ['present', 'nullable', 'integer'],
            'paid_until' => ['required_with:plan_id', 'nullable', 'date_format:Y-m-d'],
        ], ['paid_until.required_with' => 'اختر تاريخ نهاية الاشتراك.']);
        $record = User::query()->findOrFail($user);
        $plan = $data['plan_id'] === null ? null : NajemPlan::query()->findOrFail($data['plan_id']);
        $record->forceFill([
            'najem_plan_id' => $plan?->id,
            'najem_plan_until' => $plan ? $data['paid_until'] : null,
            'najem_plan_request' => null,
        ])->save();

        return response()->json(['id' => $record->id, 'plan_id' => $plan?->id, 'plan_name' => $plan?->name_ar, 'paid_until' => $plan ? $data['paid_until'] : null]);
    }

    private function user(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail($data['user_id']);
    }

    private function account(User $user): array
    {
        $plan = $user->najem_plan_id ? NajemPlan::query()->find($user->najem_plan_id) : null;
        $until = $this->date($user->najem_plan_until);

        return [
            'phone' => $user->najem_phone,
            'telegram' => $user->najem_telegram,
            'contact_email' => $user->najem_contact_email,
            'memory_url' => $user->najem_memory_url,
            'plan' => $plan ? $this->planRow($plan) : null,
            'paid_until' => $until,
            'plan_active' => $plan !== null && $until !== null && $until >= now()->toDateString(),
            'requested_plan_id' => $user->najem_plan_request,
            'payments_enabled' => app(ZiinaService::class)->configured(),
            'usage' => app(PlanLimits::class)->usage($user),
        ];
    }

    private function planRow(NajemPlan $plan): array
    {
        return [
            'id' => $plan->id,
            'slug' => $plan->slug,
            'name_ar' => $plan->name_ar,
            'audience_ar' => $plan->audience_ar,
            'price_aed' => $plan->price_aed,
            'features' => $plan->features ?? [],
            'recommended' => $plan->recommended,
            'active' => $plan->active,
        ];
    }

    private function date(mixed $value): ?string
    {
        return $value ? substr((string) $value, 0, 10) : null;
    }
}

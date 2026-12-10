<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\NajemPayment;
use App\Models\NajemPlan;
use App\Models\User;
use App\Services\Payments\ZiinaService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Plan payments through Ziina. A checkout records a pending payment and opens Ziina's payment
 * page; when the visitor returns, or Ziina's webhook arrives, the payment is read back from
 * Ziina and, if completed for the right amount, the account's plan is extended by one month.
 * Settling the same payment twice changes nothing.
 */
class PaymentController extends Controller
{
    private const OFF = 'الدفع الإلكتروني غير مفعّل بعد. اطلب الباقة وتتواصل معك الإدارة.';

    public function __construct(private readonly ZiinaService $ziina) {}

    /** Starts paying for one month of a plan at today's price plus VAT: answers with the payment page. */
    public function checkout(Request $request): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['required', 'integer', 'min:1'],
            'plan_id' => ['required', 'integer', 'min:1'],
            'return_url' => ['required', 'url', 'max:300'],
        ]);
        if (! $this->ziina->configured()) {
            return response()->json(['message' => self::OFF], 503);
        }
        $user = User::query()->findOrFail($data['user_id']);
        $plan = NajemPlan::query()->where('active', true)->findOrFail($data['plan_id']);

        $amount = $plan->price_aed * 100;
        $vat = (int) round($amount * (float) config('najem_orchestrator.plan_vat_percent', 5) / 100);
        $payment = NajemPayment::query()->create([
            'user_id' => $user->id,
            'plan_id' => $plan->id,
            'plan_name' => $plan->name_ar,
            'amount_fils' => $amount,
            'vat_fils' => $vat,
            'total_fils' => $amount + $vat,
            'test' => $this->ziina->testMode(),
        ]);

        $back = $data['return_url'];
        $intent = $this->ziina->createIntent(
            $payment->total_fils,
            "نجم للذكاء الاصطناعي: باقة {$plan->name_ar} لشهر واحد",
            "{$back}?paid={$payment->id}#plan",
            "{$back}?pay=canceled#plan",
            "{$back}?paid={$payment->id}#plan",
        );
        if (! $intent || blank($intent['redirect_url'] ?? null)) {
            $payment->update(['status' => NajemPayment::FAILED]);

            return response()->json(['message' => 'تعذر فتح صفحة الدفع الآن. حاول بعد قليل.'], 502);
        }
        $payment->update(['intent_id' => $intent['id']]);

        return response()->json(['url' => $intent['redirect_url']], 201);
    }

    /** Back from the payment page: read the account's payment from Ziina and record the outcome. */
    public function confirm(Request $request, int $payment): JsonResponse
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);
        $record = NajemPayment::query()->where('user_id', $data['user_id'])->findOrFail($payment);
        if ($record->status === NajemPayment::PENDING && $record->intent_id) {
            $record = $this->settle($record->intent_id) ?? $record;
        }

        return response()->json($this->row($record));
    }

    /**
     * Ziina's webhook, passed on by the BFF with the raw body and its signature. The signature
     * proves the call is Ziina's; even so the payment is read back from Ziina before it counts.
     */
    public function webhook(Request $request): JsonResponse
    {
        $data = $request->validate(['body' => ['required', 'string', 'max:20000'], 'signature' => ['nullable', 'string', 'max:200']]);
        if (! $this->ziina->validSignature($data['body'], $data['signature'] ?? null)) {
            return response()->json(['message' => 'forbidden'], 403);
        }
        $event = json_decode($data['body'], true);
        if (is_array($event) && ($event['event'] ?? null) === 'payment_intent.status.updated' && is_string($event['data']['id'] ?? null)) {
            $this->settle($event['data']['id']);
        }

        return response()->json(['ok' => true]);
    }

    /** Reads the payment from Ziina and applies it. Null while unfinished, unknown or unreachable. */
    private function settle(string $intentId): ?NajemPayment
    {
        $intent = $this->ziina->getIntent($intentId);
        if (! $intent || ! in_array($intent['status'], [NajemPayment::COMPLETED, NajemPayment::FAILED, NajemPayment::CANCELED], true)) {
            return null;
        }

        return DB::transaction(function () use ($intent) {
            $payment = NajemPayment::query()->where('intent_id', $intent['id'])->lockForUpdate()->first();
            if (! $payment || $payment->status === NajemPayment::COMPLETED) {
                return $payment; // not ours, or already applied
            }
            // A completed payment for the wrong amount or currency never turns a plan on.
            $paid = $intent['status'] === NajemPayment::COMPLETED
                && $intent['amount'] === $payment->total_fils && strtoupper((string) ($intent['currency_code'] ?? '')) === 'AED'
                // A test payment moves no money: once the gateway is live it never turns a plan on.
                && (! $payment->test || $this->ziina->testMode());
            if (! $paid) {
                $payment->update(['status' => $intent['status'] === NajemPayment::CANCELED ? NajemPayment::CANCELED : NajemPayment::FAILED]);

                return $payment;
            }

            $user = User::query()->lockForUpdate()->find($payment->user_id);
            $from = Carbon::today();
            if ($user) {
                // Renewing the same plan before it ends adds the month to the end.
                $until = $user->najem_plan_until ? Carbon::parse(substr((string) $user->najem_plan_until, 0, 10)) : null;
                if ((int) $user->najem_plan_id === $payment->plan_id && $until && $until->gte($from)) {
                    $from = $until;
                }
                $user->forceFill([
                    'najem_plan_id' => $payment->plan_id,
                    'najem_plan_until' => $from->copy()->addMonthNoOverflow()->toDateString(),
                    'najem_plan_request' => null,
                ])->save();
            }
            $payment->update([
                'status' => NajemPayment::COMPLETED,
                'paid_from' => $from->toDateString(),
                'paid_until' => $from->copy()->addMonthNoOverflow()->toDateString(),
                'completed_at' => now(),
            ]);

            return $payment;
        });
    }

    /** The account's own payments, newest first. */
    public function mine(Request $request): JsonResponse
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);
        $rows = NajemPayment::query()->where('user_id', $data['user_id'])->where('status', NajemPayment::COMPLETED)->latest('id')->limit(12)->get();

        return response()->json(['data' => $rows->map($this->row(...))]);
    }

    public function adminIndex(Request $request): JsonResponse
    {
        $request->validate(['page' => ['sometimes', 'integer', 'min:1']]);
        $page = NajemPayment::query()->where('status', NajemPayment::COMPLETED)->latest('id')->paginate(10);
        $users = User::query()->whereIn('id', collect($page->items())->pluck('user_id'))->get()->keyBy('id');

        return response()->json([
            'data' => collect($page->items())->map(fn (NajemPayment $p) => $this->row($p) + [
                'user_name' => $users[$p->user_id]->name ?? 'حساب محذوف',
                'user_email' => $users[$p->user_id]->email ?? null,
            ]),
            'page' => $page->currentPage(),
            'last_page' => $page->lastPage(),
            'total' => $page->total(),
        ]);
    }

    public function gateway(): JsonResponse
    {
        return response()->json($this->ziina->status());
    }

    /**
     * Sets the Ziina API token and/or the test switch. A new token is tried first by pointing
     * Ziina's payment notifications at this site; a token Ziina refuses is not saved.
     */
    public function updateGateway(Request $request): JsonResponse
    {
        $data = $request->validate([
            'token' => ['sometimes', 'string', 'min:20', 'max:2000', 'regex:/^[A-Za-z0-9_\-.:=+\/]+$/'],
            'test' => ['sometimes', 'boolean'],
            'webhook_url' => ['required_with:token', 'url', 'max:300'],
            'by' => ['nullable', 'email', 'max:190'],
        ], ['token.min' => 'المفتاح أقصر من المعتاد.', 'token.regex' => 'المفتاح يحتوي على رموز غير متوقعة.']);

        if (isset($data['token'])) {
            $secret = Str::random(48);
            if (! $this->ziina->registerWebhook($data['token'], $data['webhook_url'], $secret)) {
                return response()->json(['message' => 'لم تقبل Ziina هذا المفتاح. تأكد أنه مفتاح API صالح وله صلاحية الإشعارات (webhooks).'], 422);
            }
            $this->ziina->save(ZiinaService::TOKEN, $data['token'], $data['by'] ?? null);
            $this->ziina->save(ZiinaService::WEBHOOK_SECRET, $secret);
        }
        if (isset($data['test'])) {
            $this->ziina->save(ZiinaService::MODE, $data['test'] ? 'test' : 'live', $data['by'] ?? null);
        }

        return $this->gateway();
    }

    public function destroyGateway(): JsonResponse
    {
        $this->ziina->forget();

        return $this->gateway();
    }

    private function row(NajemPayment $payment): array
    {
        return [
            'id' => $payment->id,
            'plan_id' => $payment->plan_id,
            'plan_name' => $payment->plan_name,
            'amount_fils' => $payment->amount_fils,
            'vat_fils' => $payment->vat_fils,
            'total_fils' => $payment->total_fils,
            'intent_id' => $payment->intent_id,
            'status' => $payment->status,
            'test' => $payment->test,
            'paid_from' => $payment->paid_from ? substr((string) $payment->paid_from, 0, 10) : null,
            'paid_until' => $payment->paid_until ? substr((string) $payment->paid_until, 0, 10) : null,
            'completed_at' => $payment->completed_at?->toIso8601String(),
        ];
    }
}

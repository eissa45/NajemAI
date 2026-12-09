<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Mail\Message;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Throwable;

/**
 * Sends a test message on each contact channel the account saved and reports what happened.
 *
 * Email goes to the contact email, or to the sign-in email when none is saved. WhatsApp and
 * Telegram have no sender yet, so they are reported as not available rather than tested.
 * Results carry polite Arabic text only; transport errors are logged without the address.
 */
class ChannelTestController extends Controller
{
    /** Test runs one account may start in the window below. */
    private const MAX_RUNS = 3;

    private const WINDOW_SECONDS = 600;

    /** Mailers that keep mail on the server instead of sending it. */
    private const NOT_SENDING = ['log', 'array'];

    public function test(Request $request): JsonResponse
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);
        $user = User::query()->findOrFail($data['user_id']);

        $key = 'channel-test:'.$user->id;
        if (RateLimiter::tooManyAttempts($key, self::MAX_RUNS)) {

            return response()->json(['message' => "جرّبت الاختبار عدة مرات. حاول مجدداً بعد بضع دقائق."], 429);
        }
        RateLimiter::hit($key, self::WINDOW_SECONDS);

        return response()->json(['channels' => [
            $this->email($user),
            $this->notBuilt('whatsapp', $user->najem_phone, 'لم يُضف رقم الهاتف.', 'الإرسال عبر واتساب لم يُفعَّل بعد.'),
            $this->notBuilt('telegram', $user->najem_telegram, 'لم يُضف اسم المستخدم في تيليجرام.', 'الإرسال عبر تيليجرام لم يُفعَّل بعد.'),
        ]]);
    }

    /** @return array{channel: string, status: string, target: ?string, message: string} */
    private function email(User $user): array
    {
        $address = $user->najem_contact_email ?: $user->email;
        $target = $address ? $this->maskEmail($address) : null;

        if (! $address) {
            return $this->row('email', 'missing', null, 'لا يوجد بريد لهذا الحساب.');
        }
        if (in_array(config('mail.default'), self::NOT_SENDING, true)) {
            return $this->row('email', 'unavailable', $target, 'إرسال البريد غير مفعّل على الخادم بعد.');
        }

        try {
            Mail::raw($this->body(), function (Message $message) use ($address): void {
                $message->to($address)->subject('نجم — رسالة اختبار لبريد المراسلة');
            });
        } catch (Throwable $e) {
            Log::warning('Channel test email was not accepted', ['user_id' => $user->id, 'error' => class_basename($e)]);

            return $this->row('email', 'failed', $target, 'تعذر إرسال رسالة الاختبار. حاول لاحقاً.');
        }

        return $this->row('email', 'sent', $target, 'أُرسلت رسالة اختبار. ابحث عنها في الوارد، وفي الرسائل غير المرغوب فيها إن لم تجدها.');
    }

    /** @return array{channel: string, status: string, target: ?string, message: string} */
    private function notBuilt(string $channel, ?string $value, string $missing, string $unavailable): array
    {
        return $value
            ? $this->row($channel, 'unavailable', $channel === 'whatsapp' ? $this->maskPhone($value) : $value, $unavailable)
            : $this->row($channel, 'missing', null, $missing);
    }

    /** @return array{channel: string, status: string, target: ?string, message: string} */
    private function row(string $channel, string $status, ?string $target, string $message): array
    {
        return compact('channel', 'status', 'target', 'message');
    }

    private function body(): string
    {
        return implode("\n", [
            'مرحباً،',
            '',
            'هذه رسالة اختبار من نجم للذكاء الاصطناعي، للتأكد من أن بريد المراسلة في حسابك يصل إليه ما يرسله نجم.',
            'لا يلزمك أي إجراء.',
            '',
            'نجم للذكاء الاصطناعي',
            'https://najemai.ae',
        ]);
    }

    private function maskEmail(string $email): string
    {
        [$local, $domain] = array_pad(explode('@', $email, 2), 2, '');

        return mb_substr($local, 0, 2).str_repeat('•', max(1, min(6, mb_strlen($local) - 2))).'@'.$domain;
    }

    private function maskPhone(string $phone): string
    {
        return mb_substr($phone, 0, 4).str_repeat('•', max(1, mb_strlen($phone) - 7)).mb_substr($phone, -3);
    }
}

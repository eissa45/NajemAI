<?php

namespace App\Services;

use App\Jobs\SyncFoodicsSales;
use App\Models\FoodicsConnection;
use App\Models\FoodicsDailySale;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * Foodics, the point of sale many UAE cafes and restaurants run on, through its API v5: connecting
 * an account with OAuth, and reading closed orders into one row of sales and output VAT per
 * business day. Najem only reads; it never creates or changes anything in Foodics.
 *
 * Foodics' raw replies go to the log only; the person sees polite Arabic.
 */
class FoodicsPos
{
    /** Closed orders are sales. Pending, active, declined, returned, joined, void and draft are not. */
    public const STATUS_CLOSED = 4;

    /** Days of history read when an account first connects: a full VAT quarter and a little more. */
    public const BACKFILL_DAYS = 100;

    /** Days a question may read live from Foodics before the rest is left to the queue. */
    public const LIVE_DAYS = 3;

    private const STATE_MINUTES = 15;

    /** Foodics returns 50 orders a page. */
    private const PAGE_SIZE = 50;

    /**
     * A guard against a reply that never ends, and a bound on one day's reading time so a queued job
     * ends inside its timeout: 200 pages is 10,000 orders in one business day.
     */
    private const MAX_PAGES = 200;

    /** Days one queued job reads, so it ends well inside the queue's retry window. */
    public const DAYS_PER_JOB = 7;

    /** Requests this instance has sent to Foodics, for pacing the ones after the first. */
    private int $requests = 0;

    public function __construct(private readonly PlanLimits $limits) {}

    public function configured(): bool
    {
        $config = config('services.foodics');

        return filled($config['client_id'] ?? null) && filled($config['client_secret'] ?? null) && filled($config['redirect_uri'] ?? null);
    }

    /** The connection this account reads: its own, or its team's. */
    public function connectionFor(?User $user): ?FoodicsConnection
    {
        $ids = $this->limits->accountIds($user);

        return $ids === [] ? null : FoodicsConnection::query()->whereIn('user_id', $ids)->oldest('id')->first();
    }

    /** Foodics' consent page; the state names the account and can be used once, within 15 minutes. */
    public function authorizeUrl(User $user): string
    {
        $nonce = Str::random(32);
        Cache::put('foodics-state:'.$nonce, $user->id, now()->addMinutes(self::STATE_MINUTES));

        return $this->consoleBase().'/authorize?'.http_build_query([
            'client_id' => config('services.foodics.client_id'),
            'state' => encrypt(['u' => $user->id, 'n' => $nonce]),
        ]);
    }

    /**
     * Completes the consent: checks the state belongs to this account and is unused, trades the code
     * for a token, then reads the last BACKFILL_DAYS of sales on the queue.
     */
    public function connect(User $user, string $state, string $code): FoodicsConnection
    {
        try {
            $payload = decrypt($state);
        } catch (DecryptException) {
            throw new RuntimeException('رابط الربط غير صالح. ابدأ الربط من جديد.');
        }
        $nonce = is_array($payload) ? (string) ($payload['n'] ?? '') : '';
        if (($payload['u'] ?? null) !== $user->id || $nonce === '' || Cache::pull('foodics-state:'.$nonce) !== $user->id) {
            throw new RuntimeException('انتهت صلاحية رابط الربط أو استُخدم من قبل. ابدأ الربط من جديد.');
        }

        try {
            $response = Http::acceptJson()->asJson()->timeout(15)->post($this->apiBase().'/oauth/token', [
                'grant_type' => 'authorization_code',
                'code' => $code,
                'client_id' => config('services.foodics.client_id'),
                'client_secret' => config('services.foodics.client_secret'),
                'redirect_uri' => config('services.foodics.redirect_uri'),
            ]);
        } catch (Throwable $e) {
            Log::warning('Foodics token request failed', ['error' => $e->getMessage()]);
            throw new RuntimeException('تعذّر الوصول إلى Foodics الآن. أعد المحاولة بعد قليل.');
        }
        $token = (string) ($response->json('access_token') ?? '');
        if (! $response->successful() || $token === '') {
            Log::warning('Foodics token request refused', ['status' => $response->status(), 'error' => $response->json('error')]);
            throw new RuntimeException('رفض Foodics منح الصلاحية. ابدأ الربط من جديد ووافق على الصلاحيات.');
        }

        $connection = $this->connectionFor($user) ?? new FoodicsConnection(['user_id' => $user->id]);
        // A new token may be for another business: the old days are not its sales.
        if ($connection->exists) {
            $connection->days()->delete();
        }
        $connection->fill(['access_token' => $token, 'business_name' => null, 'synced_through' => null, 'sync_error' => null])->save();
        $connection->forceFill(['business_name' => $this->businessName($connection)])->save();

        $today = CarbonImmutable::today();
        SyncFoodicsSales::dispatch($connection->id, $today->subDays(self::BACKFILL_DAYS)->toDateString(), $today->subDay()->toDateString());

        return $connection->refresh();
    }

    /**
     * Forgets the connection and its sales. Foodics keeps the grant until the person removes Najem
     * from the apps in their Foodics console; the page says so.
     */
    public function disconnect(FoodicsConnection $connection): void
    {
        $connection->delete();
    }

    /** Reads each day from $from to $to again and keeps its totals. */
    public function sync(FoodicsConnection $connection, CarbonImmutable $from, CarbonImmutable $to, bool $pace = true): void
    {
        try {
            for ($day = $from; $day->lte($to); $day = $day->addDay()) {
                $this->syncDay($connection, $day, $pace);
            }
        } catch (RuntimeException $e) {
            $connection->forceFill(['sync_error' => Str::limit($e->getMessage(), 290)])->save();
            throw $e;
        }
        $through = $connection->synced_through ? CarbonImmutable::parse($connection->synced_through) : null;
        $connection->forceFill([
            'synced_through' => $through === null || $to->gt($through) ? $to->toDateString() : $through->toDateString(),
            'sync_error' => null,
        ])->save();
    }

    /** One business day of closed orders, page by page, kept as one row. */
    public function syncDay(FoodicsConnection $connection, CarbonImmutable $day, bool $pace = false): FoodicsDailySale
    {
        $date = $day->toDateString();
        $orders = $net = $vat = $total = 0;
        $after = '0';
        $seen = [];

        for ($page = 0; $page < self::MAX_PAGES; $page++) {
            if ($pace) {
                $this->pause();
            }
            $rows = $this->get($connection, 'orders', [
                'filter[business_date]' => $date,
                'filter[status]' => self::STATUS_CLOSED,
                'filter[reference_after]' => $after,
                'sort' => 'reference',
            ])['data'] ?? [];
            if (! is_array($rows) || $rows === []) {
                break;
            }
            $last = null;
            foreach ($rows as $row) {
                $order = is_array($row['order'] ?? null) ? $row['order'] : $row;
                $last = $order['reference'] ?? $last;
                $id = (string) ($order['id'] ?? '');
                if (($id !== '' && isset($seen[$id])) || (int) ($order['status'] ?? 0) !== self::STATUS_CLOSED
                    || (string) ($order['business_date'] ?? '') !== $date) {
                    continue;
                }
                $seen[$id] = true;
                $orderTotal = $this->fils($order['total_price'] ?? 0);
                $orderVat = 0;
                foreach ($order['taxes'] ?? [] as $tax) {
                    $orderVat += $this->fils($tax['pivot']['amount'] ?? $tax['amount'] ?? 0);
                }
                $orders++;
                $total += $orderTotal;
                $vat += $orderVat;
                $net += $orderTotal - $orderVat;
            }
            if (count($rows) < self::PAGE_SIZE || $last === null || (string) $last === $after) {
                break;
            }
            $after = (string) $last;
        }

        return FoodicsDailySale::query()->updateOrCreate(
            ['foodics_connection_id' => $connection->id, 'business_date' => $date],
            ['orders' => $orders, 'net_fils' => $net, 'vat_fils' => $vat, 'total_fils' => $total, 'synced_at' => now()],
        );
    }

    /**
     * Sales and output VAT from $from to $to. Today, and a day read before it closed, are read again
     * live; a day never read is read live while at most LIVE_DAYS need it, the rest go to the queue
     * and are counted as missing.
     *
     * @return array{orders: int, net_fils: int, vat_fils: int, total_fils: int, days: int, missing_days: int}
     */
    public function summary(FoodicsConnection $connection, CarbonImmutable $from, CarbonImmutable $to, ?CarbonImmutable $today = null): array
    {
        $today ??= CarbonImmutable::today();
        $to = $to->gt($today) ? $today : $to;
        // whereDate: SQLite keeps a date with a time (2026-09-30 00:00:00), which a plain between on the last day misses.
        $rows = $connection->days()->whereDate('business_date', '>=', $from->toDateString())->whereDate('business_date', '<=', $to->toDateString())->get()
            ->keyBy(fn (FoodicsDailySale $row) => $row->business_date->toDateString());

        $stale = [];
        for ($day = $from; $day->lte($to); $day = $day->addDay()) {
            $row = $rows->get($day->toDateString());
            // A day is final once read after it ended (with a few hours for late closes).
            if ($row === null || $row->synced_at->lt($day->addDay()->addHours(4))) {
                $stale[] = $day;
            }
        }
        // Today and the latest days first: they change most.
        usort($stale, fn ($a, $b) => $b <=> $a);
        $live = array_slice($stale, 0, self::LIVE_DAYS);
        foreach ($live as $day) {
            $rows->put($day->toDateString(), $this->syncDay($connection, $day));
        }
        $queued = array_slice($stale, self::LIVE_DAYS);
        $missing = 0;
        foreach ($queued as $day) {
            if (! $rows->has($day->toDateString())) {
                $missing++;
            }
        }
        if ($queued !== []) {
            SyncFoodicsSales::dispatch($connection->id, min($queued)->toDateString(), max($queued)->toDateString());
        }

        return [
            'orders' => (int) $rows->sum('orders'),
            'net_fils' => (int) $rows->sum('net_fils'),
            'vat_fils' => (int) $rows->sum('vat_fils'),
            'total_fils' => (int) $rows->sum('total_fils'),
            'days' => $rows->count(),
            'missing_days' => $missing,
        ];
    }

    /**
     * Foodics allows 90 requests a minute for a token. A run of reads waits between every request,
     * across pages and across days, so a backfill of many quiet days stays under it.
     */
    private function pause(): void
    {
        if ($this->requests++ > 0) {
            usleep(max(0, (int) config('services.foodics.pause_ms', 700)) * 1000);
        }
    }

    /** The business name, when Foodics tells it; a missing name never fails the connection. */
    private function businessName(FoodicsConnection $connection): ?string
    {
        try {
            $name = $this->get($connection, 'whoami')['data']['business']['name'] ?? null;
        } catch (RuntimeException) {
            return null;
        }

        return is_string($name) && $name !== '' ? Str::limit($name, 190) : null;
    }

    /** @return array<string, mixed> */
    private function get(FoodicsConnection $connection, string $path, array $query = []): array
    {
        try {
            $response = Http::withHeaders(['Authorization' => 'Bearer '.$connection->access_token])
                ->acceptJson()->timeout(20)->get($this->apiBase().'/v5/'.$path, $query);
        } catch (Throwable $e) {
            Log::warning('Foodics request failed', ['path' => $path, 'error' => $e->getMessage()]);
            throw new RuntimeException('تعذّر الوصول إلى Foodics الآن. أعد المحاولة بعد قليل.');
        }

        return $this->body($response, $path);
    }

    /** @return array<string, mixed> */
    private function body(Response $response, string $path): array
    {
        if ($response->successful()) {
            return $response->json() ?? [];
        }
        Log::warning('Foodics replied with an error', ['path' => $path, 'status' => $response->status(), 'message' => $response->json('message')]);

        throw new RuntimeException(match (true) {
            $response->status() === 401 => 'انتهت صلاحية الربط مع Foodics. افصل الربط ثم اربطه من جديد.',
            $response->status() === 403 => 'لم يمنح Foodics نجم صلاحية قراءة الطلبات. اربط الحساب من جديد ووافق على الصلاحيات.',
            $response->status() === 429 => 'وصل Foodics إلى حد الطلبات المسموح. أعد المحاولة بعد دقيقة.',
            default => 'رفض Foodics الطلب. أعد المحاولة لاحقاً.',
        });
    }

    private function fils(mixed $amount): int
    {
        return is_numeric($amount) ? (int) round(((float) $amount) * 100) : 0;
    }

    private function apiBase(): string
    {
        return config('services.foodics.sandbox') ? 'https://api-sandbox.foodics.com' : 'https://api.foodics.com';
    }

    private function consoleBase(): string
    {
        return config('services.foodics.sandbox') ? 'https://console-sandbox.foodics.com' : 'https://console.foodics.com';
    }
}
